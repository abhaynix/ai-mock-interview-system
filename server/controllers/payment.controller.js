import crypto from "node:crypto";
import Razorpay from "razorpay";
import prisma from "../config/prisma.js";
import logger from "../config/logger.js";
import { getCookieOptions } from "../config/cookies.js";
import {
  PAYMENT_EVENTS,
  buildPaymentEventPayload,
  getCreditPack,
  getPackDisplayName,
  getRazorpayConfig,
  listCreditPacks,
  sanitizeErrorText,
  verifyCheckoutSignature,
  verifyWebhookSignature,
} from "../utils/payment.js";

function createRazorpayClient(keyId, keySecret) {
  return new Razorpay({
    key_id: keyId,
    key_secret: keySecret,
  });
}

function logPaymentEvent(payload) {
  const level = payload.event === PAYMENT_EVENTS.FAILED ? "warn" : "info";
  logger[level]({ paymentEvent: payload }, payload.event);
}

async function persistPaymentEvent(db, payload, paymentRowId = null, extra = {}) {
  logPaymentEvent(payload);
  if (!db?.paymentEvent?.create) return payload;
  try {
    await db.paymentEvent.create({
      data: {
        paymentId: paymentRowId,
        userId: payload.user_id,
        eventName: payload.event,
        packId: payload.pack_id,
        packName: payload.pack_name,
        amountInr: payload.amount_inr,
        amountPaise: payload.amount_paise,
        currency: payload.currency,
        creditsAdded: payload.credits_added,
        razorpayOrderId: payload.razorpay_order_id,
        razorpayPaymentId: payload.razorpay_payment_id,
        status: payload.status,
        errorCode: payload.error_code,
        errorReason: payload.error_reason,
        ...extra,
      },
    });
  } catch (err) {
    logger.warn(
      { err, event: payload.event, orderId: payload.razorpay_order_id },
      "failed to persist payment event",
    );
  }
  return payload;
}

const ORDER_TIMEOUT_MS = 15_000;

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("Razorpay request timed out")), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

async function failTransaction(id, failEvent) {
  try {
    await prisma.paymentTransaction.update({
      where: { id },
      data: {
        status: "failed",
        errorCode: failEvent.error_code,
        failureReason: failEvent.error_reason,
        lastEvent: PAYMENT_EVENTS.FAILED,
        eventMetadata: failEvent,
      },
    });
  } catch (err) {
    logger.warn({ err, transactionId: id }, "failed to mark payment transaction as failed");
  }
  await persistPaymentEvent(prisma, failEvent, id);
}

async function requireActiveUser(req, res) {
  const user = await prisma.user.findUnique({
    where: { id: req.userId },
  });

  if (!user) {
    const cookieOpts = getCookieOptions();
    res.clearCookie("token", cookieOpts);
    res.clearCookie("refreshToken", cookieOpts);
    res.status(401).json({ message: "Authentication required." });
    return null;
  }

  if (user.isActive === false) {
    await prisma.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    const cookieOpts = getCookieOptions();
    res.clearCookie("token", cookieOpts);
    res.clearCookie("refreshToken", cookieOpts);
    res.status(401).json({ message: "Authentication required." });
    return null;
  }

  return user;
}

/**
 * Atomically transitions a Payment from "created" | "failed" | "cancelled" -> "paid"
 * and increments the user's credits exactly once. Safe against concurrent
 * /verify + /webhook calls and replays.
 */
async function settlePaidOrder({ razorpayOrderId, razorpayPaymentId, expectedUserId = null }) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.paymentTransaction.findUnique({
      where: { razorpayOrderId },
    });

    if (!existing) {
      return { outcome: "not_found" };
    }

    if (expectedUserId && existing.userId !== expectedUserId) {
      return { outcome: "forbidden" };
    }

    const packName = getPackDisplayName(existing.planId, existing.packName);
    const currency = existing.currency || "INR";

    if (existing.status === "paid") {
      if (existing.razorpayPaymentId && existing.razorpayPaymentId !== razorpayPaymentId) {
        return { outcome: "payment_mismatch" };
      }
      const currentUser = await tx.user.findUnique({
        where: { id: existing.userId },
        select: { credits: true },
      });
      return {
        outcome: "already_settled",
        credits: currentUser?.credits ?? 0,
        creditsAdded: 0,
        payment: existing,
        event:
          existing.eventMetadata && typeof existing.eventMetadata === "object" && existing.eventMetadata.event
            ? existing.eventMetadata
            : buildPaymentEventPayload({
                event: PAYMENT_EVENTS.SUCCEEDED,
                userId: existing.userId,
                packId: existing.planId,
                packName,
                amountPaise: existing.amountPaise,
                currency,
                creditsAdded: 0,
                razorpayOrderId,
                razorpayPaymentId: existing.razorpayPaymentId || razorpayPaymentId,
                status: "paid",
              }),
      };
    }

    const eventPayload = buildPaymentEventPayload({
      event: PAYMENT_EVENTS.SUCCEEDED,
      userId: existing.userId,
      packId: existing.planId,
      packName,
      amountPaise: existing.amountPaise,
      currency,
      creditsAdded: existing.creditsToGrant,
      razorpayOrderId,
      razorpayPaymentId,
      status: "paid",
    });

    const transitioned = await tx.paymentTransaction.updateMany({
      where: {
        id: existing.id,
        status: { in: ["created", "failed", "cancelled"] },
        ...(expectedUserId ? { userId: expectedUserId } : {}),
      },
      data: {
        status: "paid",
        creditedAt: new Date(),
        razorpayPaymentId,
        errorCode: null,
        failureReason: null,
        lastEvent: PAYMENT_EVENTS.SUCCEEDED,
        eventMetadata: eventPayload,
      },
    });

    if (transitioned.count === 0) {
      const latest = await tx.paymentTransaction.findUnique({
        where: { id: existing.id },
      });
      if (latest?.razorpayPaymentId && latest.razorpayPaymentId !== razorpayPaymentId) {
        return { outcome: "payment_mismatch" };
      }
      const currentUser = await tx.user.findUnique({
        where: { id: existing.userId },
        select: { credits: true },
      });
      return {
        outcome: "already_settled",
        credits: currentUser?.credits ?? 0,
        creditsAdded: 0,
        payment: latest || existing,
        event:
          latest?.eventMetadata && typeof latest.eventMetadata === "object" && latest.eventMetadata.event
            ? latest.eventMetadata
            : { ...eventPayload, credits_added: 0 },
      };
    }

    const updatedUser = await tx.user.update({
      where: { id: existing.userId },
      data: { credits: { increment: existing.creditsToGrant } },
    });

    await tx.creditTransaction.create({
      data: {
        userId: existing.userId,
        amount: existing.creditsToGrant,
        transactionType: "credit_purchase",
        description: `Purchased ${packName} (${existing.creditsToGrant} credits)`,
        idempotencyKey: `payment:${existing.razorpayOrderId}`,
      },
    });

    await persistPaymentEvent(tx, eventPayload, existing.id);

    return {
      outcome: "credited",
      credits: updatedUser.credits,
      creditsAdded: existing.creditsToGrant,
      payment: {
        ...existing,
        packName,
        currency,
        status: "paid",
        razorpayPaymentId,
        lastEvent: PAYMENT_EVENTS.SUCCEEDED,
        eventMetadata: eventPayload,
      },
      event: eventPayload,
    };
  });
}

export const getPaymentPacks = async (_req, res) => {
  const config = getRazorpayConfig();

  if (!config.isCheckoutConfigured) {
    return res.status(200).json({
      message: "Payments are currently unavailable.",
      configured: false,
      keyId: null,
      packs: [],
    });
  }

  return res.status(200).json({
    configured: true,
    keyId: config.keyId,
    packs: listCreditPacks(),
  });
};

export const getPaymentHistory = async (req, res) => {
  try {
    const user = await requireActiveUser(req, res);
    if (!user) return;

    const rows = await prisma.paymentTransaction.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { events: { orderBy: { createdAt: "asc" } } },
    });

    const payments = rows.map((row) => ({
      id: row.id,
      packId: row.planId,
      email: row.email || null,
      packName: getPackDisplayName(row.planId, row.packName),
      amountPaise: row.amountPaise,
      amountInr: Math.round(row.amountPaise / 100),
      currency: row.currency || "INR",
      credits: row.creditsToGrant,
      status: row.status,
      razorpayOrderId: row.razorpayOrderId,
      razorpayPaymentId: row.razorpayPaymentId || null,
      errorCode: row.errorCode || null,
      errorReason: row.failureReason || null,
      creditedAt: row.creditedAt || null,
      steps: (row.events || []).map((e) => ({
        name: e.eventName,
        at: e.createdAt,
        reason: e.errorReason || null,
      })),
      lastEvent: row.lastEvent || null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));

    return res.status(200).json({ payments });
  } catch (error) {
    logger.error({ err: error, userId: req.userId }, "get payment history failed");
    return res.status(500).json({ message: "Could not load payment history." });
  }
};

export const createPaymentOrder = async (req, res) => {
  let activeUser = null;
  let activePack = null;
  let transaction = null;

  try {
    const config = getRazorpayConfig();
    if (!config.isCheckoutConfigured) {
      return res.status(503).json({ message: "Payments are not configured." });
    }

    const user = await requireActiveUser(req, res);
    if (!user) return;
    activeUser = user;

    const { packId } = req.body || {};
    const pack = getCreditPack(packId);
    if (!pack) {
      return res.status(400).json({ message: "Invalid credit pack selected." });
    }
    activePack = pack;

    const initiatedEvent = buildPaymentEventPayload({
      event: PAYMENT_EVENTS.INITIATED,
      userId: user.id,
      packId: pack.id,
      packName: pack.name,
      amountPaise: pack.amountPaise,
      amountInr: pack.amountInr,
      currency: pack.currency,
      creditsAdded: pack.credits,
      status: "created",
    });
    transaction = await prisma.paymentTransaction.create({
      data: {
        userId: user.id,
        email: user.email,
        planId: pack.id,
        packName: pack.name,
        amountPaise: pack.amountPaise,
        currency: pack.currency,
        creditsToGrant: pack.credits,
        status: "created",
        lastEvent: PAYMENT_EVENTS.INITIATED,
        eventMetadata: initiatedEvent,
      },
    });
    await persistPaymentEvent(prisma, initiatedEvent, transaction.id);

    const razorpay = createRazorpayClient(config.keyId, config.keySecret);
    const receipt = `rcpt_${crypto.randomBytes(10).toString("hex")}`;

    const order = await withTimeout(razorpay.orders.create({
      amount: pack.amountPaise,
      currency: pack.currency,
      receipt,
      notes: {
        userId: user.id,
        packId: pack.id,
        packName: pack.name,
        amountInr: String(pack.amountInr),
        credits: String(pack.credits),
      },
    }), ORDER_TIMEOUT_MS);

    if (!order?.id) {
      const failEvent = buildPaymentEventPayload({
        event: PAYMENT_EVENTS.FAILED,
        userId: user.id,
        packId: pack.id,
        packName: pack.name,
        amountPaise: pack.amountPaise,
        amountInr: pack.amountInr,
        currency: pack.currency,
        creditsAdded: 0,
        status: "failed",
        errorCode: "ORDER_CREATE_EMPTY",
        errorReason: "Payment provider did not return an order ID.",
      });
      await failTransaction(transaction.id, failEvent);
      return res.status(502).json({ message: "Failed to create payment order." });
    }

    const orderEvent = buildPaymentEventPayload({
      event: PAYMENT_EVENTS.ORDER_CREATED,
      userId: user.id,
      packId: pack.id,
      packName: pack.name,
      amountPaise: pack.amountPaise,
      amountInr: pack.amountInr,
      currency: pack.currency,
      creditsAdded: pack.credits,
      razorpayOrderId: order.id,
      status: "created",
    });

    await prisma.paymentTransaction.update({
      where: { id: transaction.id },
      data: {
        razorpayOrderId: order.id,
        lastEvent: PAYMENT_EVENTS.ORDER_CREATED,
        eventMetadata: orderEvent,
      },
    });

    await persistPaymentEvent(prisma, orderEvent, transaction.id);

    return res.status(200).json({
      orderId: order.id,
      amount: pack.amountPaise,
      amountInr: pack.amountInr,
      currency: pack.currency,
      keyId: config.keyId,
      pack,
      prefill: { name: user.name, email: user.email },
      event: orderEvent,
    });
  } catch (error) {
    logger.error(
      { err: error?.message, statusCode: error?.statusCode, userId: req.userId },
      "create payment order failed",
    );

    if (activeUser && activePack) {
      const errorCode =
        error?.error?.code || (error?.statusCode === 401 ? "AUTH_FAILED" : "ORDER_CREATE_ERROR");
      const errorReason =
        error?.error?.description ||
        (error?.statusCode === 401
          ? "Payment provider authentication failed."
          : "Could not initialize payment order.");
      const failEvent = buildPaymentEventPayload({
          event: PAYMENT_EVENTS.FAILED,
          userId: activeUser.id,
          packId: activePack.id,
          packName: activePack.name,
          amountPaise: activePack.amountPaise,
          amountInr: activePack.amountInr,
          currency: activePack.currency,
          creditsAdded: 0,
          status: "failed",
          errorCode: String(errorCode),
          errorReason: String(errorReason),
        });
      if (transaction) await failTransaction(transaction.id, failEvent);
      else await persistPaymentEvent(prisma, failEvent);
    }

    if (error?.statusCode === 401) {
      return res.status(502).json({
        message: "Payment provider authentication failed. Please check Razorpay credentials.",
      });
    }
    return res.status(500).json({ message: "Could not initialize payment. Please try again." });
  }
};

export const verifyPayment = async (req, res) => {
  try {
    const config = getRazorpayConfig();
    if (!config.isCheckoutConfigured) {
      return res.status(503).json({ message: "Payments are not configured." });
    }

    const user = await requireActiveUser(req, res);
    if (!user) return;

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};

    if (
      typeof razorpay_order_id !== "string" ||
      !razorpay_order_id.trim() ||
      typeof razorpay_payment_id !== "string" ||
      !razorpay_payment_id.trim() ||
      typeof razorpay_signature !== "string" ||
      !razorpay_signature.trim()
    ) {
      return res.status(400).json({ message: "Missing payment verification fields." });
    }

    const orderId = razorpay_order_id.trim();
    const paymentId = razorpay_payment_id.trim();

    const isValid = verifyCheckoutSignature({
      orderId,
      paymentId,
      signature: razorpay_signature,
      secret: config.keySecret,
    });

    if (!isValid) {
      const existing = await prisma.paymentTransaction.findUnique({ where: { razorpayOrderId: orderId } });
      if (existing && existing.userId === user.id && existing.status !== "paid") {
        const failEvent = buildPaymentEventPayload({
          event: PAYMENT_EVENTS.FAILED,
          userId: user.id,
          packId: existing.planId,
          packName: getPackDisplayName(existing.planId, existing.packName),
          amountPaise: existing.amountPaise,
          currency: existing.currency || "INR",
          creditsAdded: 0,
          razorpayOrderId: orderId,
          razorpayPaymentId: paymentId,
          status: "failed",
          errorCode: "INVALID_SIGNATURE",
          errorReason: "Payment signature verification failed.",
        });
        await prisma.paymentTransaction.updateMany({
          where: { id: existing.id, userId: user.id, status: { in: ["created", "cancelled"] } },
          data: {
            status: "failed",
            errorCode: failEvent.error_code,
            failureReason: failEvent.error_reason,
            lastEvent: PAYMENT_EVENTS.FAILED,
            eventMetadata: failEvent,
          },
        });
        await persistPaymentEvent(prisma, failEvent, existing.id);
      }
      return res.status(400).json({ message: "Invalid payment signature." });
    }

    const result = await settlePaidOrder({
      razorpayOrderId: orderId,
      razorpayPaymentId: paymentId,
      expectedUserId: user.id,
    });

    if (result.outcome === "not_found") {
      return res.status(404).json({ message: "Payment order not found." });
    }
    if (result.outcome === "forbidden") {
      return res.status(403).json({ message: "You are not authorized to verify this order." });
    }
    if (result.outcome === "payment_mismatch") {
      return res.status(409).json({
        message: "This order has already been paid with a different payment ID.",
      });
    }

    const settledPayment = result.payment;
    const packName = getPackDisplayName(settledPayment.planId, settledPayment.packName);

    return res.status(200).json({
      verified: true,
      alreadyProcessed: result.outcome === "already_settled",
      credits: result.credits,
      creditsAdded: result.creditsAdded,
      amountPaise: settledPayment.amountPaise,
      amountInr: Math.round(settledPayment.amountPaise / 100),
      currency: settledPayment.currency || "INR",
      packId: settledPayment.planId,
      packName,
      status: "paid",
      orderId,
      paymentId,
      event: result.event,
    });
  } catch (error) {
    if (error?.code === "P2002") {
      return res.status(409).json({ message: "This payment has already been processed." });
    }
    logger.error({ err: error, userId: req.userId }, "verify payment failed");
    return res.status(500).json({ message: "Payment verification failed." });
  }
};

/**
 * Records client-observed terminal checkout events (failed or cancelled) for
 * the authenticated user's own unpaid order. Never transitions a paid order.
 */
export const recordPaymentEvent = async (req, res) => {
  try {
    const user = await requireActiveUser(req, res);
    if (!user) return;

    const { razorpay_order_id, status, razorpay_payment_id, error_code, error_reason } =
      req.body || {};

    if (typeof razorpay_order_id !== "string" || !razorpay_order_id.trim()) {
      return res.status(400).json({ message: "razorpay_order_id is required." });
    }
    if (status !== "failed" && status !== "cancelled" && status !== "checkout_opened") {
      return res
        .status(400)
        .json({ message: 'status must be "failed", "cancelled" or "checkout_opened".' });
    }

    const orderId = razorpay_order_id.trim();
    const existing = await prisma.paymentTransaction.findUnique({
      where: { razorpayOrderId: orderId },
    });

    if (!existing) {
      return res.status(404).json({ message: "Payment order not found." });
    }
    if (existing.userId !== user.id) {
      return res.status(403).json({ message: "You are not authorized to update this order." });
    }
    if (existing.status === "paid") {
      return res.status(200).json({ recorded: false, status: "paid" });
    }

    if (status === "checkout_opened") {
      const openedEvent = buildPaymentEventPayload({
        event: PAYMENT_EVENTS.CHECKOUT_OPENED,
        userId: user.id,
        packId: existing.planId,
        packName: getPackDisplayName(existing.planId, existing.packName),
        amountPaise: existing.amountPaise,
        currency: existing.currency || "INR",
        razorpayOrderId: orderId,
        status: existing.status,
      });
      await persistPaymentEvent(prisma, openedEvent, existing.id);
      return res.status(200).json({ recorded: true, status: existing.status });
    }

    const eventName =
      status === "cancelled" ? PAYMENT_EVENTS.CANCELLED : PAYMENT_EVENTS.FAILED;
    const cleanPaymentId =
      typeof razorpay_payment_id === "string" && razorpay_payment_id.trim()
        ? razorpay_payment_id.trim().slice(0, 120)
        : null;
    const cleanErrorCode =
      status === "failed"
        ? sanitizeErrorText(error_code || "CHECKOUT_FAILED", 80)
        : sanitizeErrorText(error_code || "USER_CANCELLED", 80);
    const cleanErrorReason =
      status === "failed"
        ? sanitizeErrorText(error_reason || "Payment could not be completed.")
        : sanitizeErrorText(error_reason || "Checkout was cancelled by the user.");

    const eventPayload = buildPaymentEventPayload({
      event: eventName,
      userId: user.id,
      packId: existing.planId,
      packName: getPackDisplayName(existing.planId, existing.packName),
      amountPaise: existing.amountPaise,
      currency: existing.currency || "INR",
      creditsAdded: 0,
      razorpayOrderId: orderId,
      razorpayPaymentId: cleanPaymentId,
      status,
      errorCode: cleanErrorCode,
      errorReason: cleanErrorReason,
    });

    // Do not downgrade an already failed order back to cancelled if Razorpay fires ondismiss after payment.failed.
    const allowedFromStatuses = status === "cancelled" ? ["created"] : ["created", "cancelled"];

    await prisma.paymentTransaction.updateMany({
      where: {
        id: existing.id,
        userId: user.id,
        status: { in: allowedFromStatuses },
      },
      data: {
        status,
        ...(cleanPaymentId && !existing.razorpayPaymentId
          ? { razorpayPaymentId: cleanPaymentId }
          : {}),
        errorCode: cleanErrorCode,
        failureReason: cleanErrorReason,
        lastEvent: eventName,
        eventMetadata: eventPayload,
      },
    });

    await persistPaymentEvent(prisma, eventPayload, existing.id);

    return res.status(200).json({ recorded: true, status, event: eventPayload });
  } catch (error) {
    logger.error({ err: error, userId: req.userId }, "record payment event failed");
    return res.status(500).json({ message: "Could not record payment event." });
  }
};

export const handleRazorpayWebhook = async (req, res) => {
  try {
    const config = getRazorpayConfig();
    if (!config.isWebhookConfigured) {
      return res.status(503).json({ message: "Payment webhooks are not configured." });
    }

    const rawBody = req.body;
    const signature = req.headers["x-razorpay-signature"];

    const isValid = verifyWebhookSignature({
      rawBody,
      signature: typeof signature === "string" ? signature : "",
      webhookSecret: config.webhookSecret,
    });

    if (!isValid) {
      return res.status(400).json({ message: "Invalid webhook signature." });
    }

    let event;
    try {
      const text = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody);
      event = JSON.parse(text);
    } catch {
      return res.status(400).json({ message: "Invalid webhook payload." });
    }

    const eventType = event?.event;
    const paymentEntity = event?.payload?.payment?.entity;
    const rawOrderId = paymentEntity?.order_id || event?.payload?.order?.entity?.id;
    const orderId = typeof rawOrderId === "string" ? rawOrderId.trim() : "";
    const paymentId =
      typeof paymentEntity?.id === "string" ? paymentEntity.id.trim() : "";

    const eventIdHeader = req.headers["x-razorpay-event-id"];
    const webhookEventId =
      typeof eventIdHeader === "string" && eventIdHeader.trim()
        ? eventIdHeader.trim().slice(0, 120)
        : null;
    if (
      webhookEventId &&
      (await prisma.paymentEvent.findUnique({ where: { webhookEventId } }))
    ) {
      return res.status(200).json({ received: true, duplicate: true });
    }
    const receivedAt = new Date();
    const isCapture = eventType === "payment.captured" || eventType === "order.paid";

    if (isCapture && orderId && paymentId) {
      const existing = await prisma.paymentTransaction.findUnique({
        where: { razorpayOrderId: orderId },
      });
      const paidAmount = paymentEntity?.amount;
      if (existing && paidAmount !== undefined && paidAmount !== existing.amountPaise) {
        logger.error(
          { orderId, paidAmount, expected: existing.amountPaise },
          "razorpay webhook amount mismatch; credits not granted",
        );
      } else {
        await settlePaidOrder({
          razorpayOrderId: orderId,
          razorpayPaymentId: paymentId,
        });
      }
    } else if (eventType === "payment.failed" && orderId) {
      const existing = await prisma.paymentTransaction.findUnique({ where: { razorpayOrderId: orderId } });
      if (existing && existing.status !== "paid") {
        const failEvent = buildPaymentEventPayload({
          event: PAYMENT_EVENTS.FAILED,
          userId: existing.userId,
          packId: existing.planId,
          packName: getPackDisplayName(existing.planId, existing.packName),
          amountPaise: existing.amountPaise,
          currency: existing.currency || "INR",
          creditsAdded: 0,
          razorpayOrderId: orderId,
          razorpayPaymentId: paymentId || null,
          status: "failed",
          errorCode: sanitizeErrorText(paymentEntity?.error_code || "PAYMENT_FAILED", 80),
          errorReason: sanitizeErrorText(
            paymentEntity?.error_description || "Payment failed at payment provider.",
          ),
        });

        await prisma.paymentTransaction.updateMany({
          where: { id: existing.id, status: { in: ["created", "cancelled"] } },
          data: {
            status: "failed",
            ...(paymentId && !existing.razorpayPaymentId
              ? { razorpayPaymentId: paymentId }
              : {}),
            errorCode: failEvent.error_code,
            failureReason: failEvent.error_reason,
            lastEvent: PAYMENT_EVENTS.FAILED,
            eventMetadata: failEvent,
          },
        });
        await persistPaymentEvent(prisma, failEvent, existing.id);
      }
    }

    // Recorded only after processing succeeds, so a failed delivery is retried.
    // createdAt is the arrival time, which keeps the timeline in the right order.
    if (orderId && (isCapture || eventType === "payment.failed")) {
      const row = await prisma.paymentTransaction.findUnique({
        where: { razorpayOrderId: orderId },
      });
      if (row) {
        const verifiedEvent = buildPaymentEventPayload({
          event: PAYMENT_EVENTS.WEBHOOK_VERIFIED,
          userId: row.userId,
          packId: row.planId,
          packName: getPackDisplayName(row.planId, row.packName),
          amountPaise: row.amountPaise,
          currency: row.currency || "INR",
          razorpayOrderId: orderId,
          razorpayPaymentId: paymentId || null,
          status: row.status,
        });
        await persistPaymentEvent(prisma, verifiedEvent, row.id, {
          webhookEventId,
          createdAt: receivedAt,
        });
      }
    }

    return res.status(200).json({ received: true });
  } catch (error) {
    if (error?.code === "P2002") {
      return res.status(200).json({ received: true, duplicate: true });
    }
    logger.error({ err: error }, "razorpay webhook processing failed");
    return res.status(500).json({ message: "Webhook processing failed." });
  }
};
