import crypto from "node:crypto";
import Razorpay from "razorpay";
import prisma from "../config/prisma.js";
import logger from "../config/logger.js";
import { getCookieOptions } from "../config/cookies.js";
import {
  getCreditPack,
  getRazorpayConfig,
  listCreditPacks,
  verifyCheckoutSignature,
  verifyWebhookSignature,
} from "../utils/payment.js";

function createRazorpayClient(keyId, keySecret) {
  return new Razorpay({
    key_id: keyId,
    key_secret: keySecret,
  });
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
 * Atomically transitions a Payment from "created" -> "paid" and increments the
 * user's credits exactly once. Safe against concurrent /verify + /webhook calls
 * and replays.
 */
async function settlePaidOrder({ razorpayOrderId, razorpayPaymentId, expectedUserId = null }) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.payment.findUnique({
      where: { razorpayOrderId },
    });

    if (!existing) {
      return { outcome: "not_found" };
    }

    if (expectedUserId && existing.userId !== expectedUserId) {
      return { outcome: "forbidden" };
    }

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
      };
    }

    const transitioned = await tx.payment.updateMany({
      where: {
        id: existing.id,
        status: { in: ["created", "failed"] },
        ...(expectedUserId ? { userId: expectedUserId } : {}),
      },
      data: {
        status: "paid",
        razorpayPaymentId,
      },
    });

    if (transitioned.count === 0) {
      const latest = await tx.payment.findUnique({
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
      };
    }

    const updatedUser = await tx.user.update({
      where: { id: existing.userId },
      data: { credits: { increment: existing.credits } },
    });

    await tx.creditTransaction.create({
      data: {
        userId: existing.userId,
        amount: existing.credits,
        transactionType: "credit_purchase",
        description: `Purchased ${existing.packId} credit pack (${existing.credits} credits)`,
        idempotencyKey: `payment:${existing.razorpayOrderId}`,
      },
    });

    return {
      outcome: "credited",
      credits: updatedUser.credits,
      creditsAdded: existing.credits,
      payment: {
        ...existing,
        status: "paid",
        razorpayPaymentId,
      },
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

export const createPaymentOrder = async (req, res) => {
  try {
    const config = getRazorpayConfig();
    if (!config.isCheckoutConfigured) {
      return res.status(503).json({ message: "Payments are not configured." });
    }

    const user = await requireActiveUser(req, res);
    if (!user) return;

    const { packId } = req.body || {};
    const pack = getCreditPack(packId);
    if (!pack) {
      return res.status(400).json({ message: "Invalid credit pack selected." });
    }

    const razorpay = createRazorpayClient(config.keyId, config.keySecret);
    const receipt = `rcpt_${crypto.randomBytes(10).toString("hex")}`;

    const order = await razorpay.orders.create({
      amount: pack.amountPaise,
      currency: pack.currency,
      receipt,
      notes: {
        userId: user.id,
        packId: pack.id,
        credits: String(pack.credits),
      },
    });

    if (!order?.id) {
      return res.status(502).json({ message: "Failed to create payment order." });
    }

    await prisma.payment.create({
      data: {
        userId: user.id,
        packId: pack.id,
        amountPaise: pack.amountPaise,
        credits: pack.credits,
        razorpayOrderId: order.id,
        status: "created",
      },
    });

    return res.status(200).json({
      orderId: order.id,
      amount: pack.amountPaise,
      currency: pack.currency,
      keyId: config.keyId,
      pack,
    });
  } catch (error) {
    logger.error({ err: error, userId: req.userId }, "create payment order failed");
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

    const isValid = verifyCheckoutSignature({
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
      signature: razorpay_signature,
      secret: config.keySecret,
    });

    if (!isValid) {
      return res.status(400).json({ message: "Invalid payment signature." });
    }

    const result = await settlePaidOrder({
      razorpayOrderId: razorpay_order_id.trim(),
      razorpayPaymentId: razorpay_payment_id.trim(),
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

    return res.status(200).json({
      verified: true,
      alreadyProcessed: result.outcome === "already_settled",
      credits: result.credits,
      creditsAdded: result.creditsAdded,
      orderId: razorpay_order_id.trim(),
      paymentId: razorpay_payment_id.trim(),
    });
  } catch (error) {
    if (error?.code === "P2002") {
      return res.status(409).json({ message: "This payment has already been processed." });
    }
    logger.error({ err: error, userId: req.userId }, "verify payment failed");
    return res.status(500).json({ message: "Payment verification failed." });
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
    const orderId =
      typeof paymentEntity?.order_id === "string" ? paymentEntity.order_id.trim() : "";
    const paymentId =
      typeof paymentEntity?.id === "string" ? paymentEntity.id.trim() : "";

    if (eventType === "payment.captured" && orderId && paymentId) {
      await settlePaidOrder({
        razorpayOrderId: orderId,
        razorpayPaymentId: paymentId,
      });
    } else if (eventType === "payment.failed" && orderId) {
      await prisma.payment.updateMany({
        where: { razorpayOrderId: orderId, status: "created" },
        data: {
          status: "failed",
          ...(paymentId ? { razorpayPaymentId: paymentId } : {}),
        },
      });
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
