import request from "supertest";
import jwt from "jsonwebtoken";
import { jest } from "@jest/globals";
import { createMockPrisma } from "./helpers/mockPrisma.js";

const mockPrisma = createMockPrisma();
jest.unstable_mockModule("../config/prisma.js", () => ({
  default: mockPrisma,
  prisma: mockPrisma,
  connectDB: jest.fn(),
  disconnectDB: jest.fn(),
  checkDatabaseHealth: jest.fn(async () => ({ ok: true })),
}));

const mockOrdersCreate = jest.fn();
jest.unstable_mockModule("razorpay", () => ({
  default: jest.fn().mockImplementation(() => ({
    orders: {
      create: mockOrdersCreate,
    },
  })),
}));

jest.unstable_mockModule("firebase-admin/app", () => ({
  initializeApp: jest.fn(),
  cert: jest.fn(),
  getApps: jest.fn(() => [{}]),
}));
jest.unstable_mockModule("firebase-admin/auth", () => ({
  getAuth: jest.fn(() => ({ verifyIdToken: jest.fn() })),
}));

const { createApp } = await import("../app.js");
const {
  computeCheckoutSignature,
  computeWebhookSignature,
  verifyCheckoutSignature,
  verifyWebhookSignature,
  sanitizeErrorText,
} = await import("../utils/payment.js");

const TEST_KEY_ID = "rzp_test_1234567890abcd";
const TEST_KEY_SECRET = "rzp_test_secret_super_private_value";
const TEST_WEBHOOK_SECRET = "rzp_webhook_secret_super_private_value";

const app = createApp();

async function csrfHeaders(cookies = []) {
  const csrfRes = await request(app).get("/api/csrf-token").set("Cookie", cookies);
  const csrfCookies = (csrfRes.headers["set-cookie"] || []).map((c) => c.split(";")[0]);
  return {
    Cookie: [...cookies, ...csrfCookies],
    "x-csrf-token": csrfRes.body.csrfToken,
  };
}

function signAccessToken(userId, role = "user") {
  return jwt.sign({ userId, role, type: "access" }, process.env.JWT_SECRET);
}

const originalEnv = {
  JWT_SECRET: process.env.JWT_SECRET,
  RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID,
  RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET,
  RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET,
};

beforeAll(() => {
  process.env.JWT_SECRET = "test-payment-jwt-secret-123";
});

afterAll(() => {
  for (const [k, v] of Object.entries(originalEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

beforeEach(() => {
  mockPrisma.__reset();
  jest.clearAllMocks();
  process.env.RAZORPAY_KEY_ID = TEST_KEY_ID;
  process.env.RAZORPAY_KEY_SECRET = TEST_KEY_SECRET;
  process.env.RAZORPAY_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
});

describe("Razorpay crypto and sanitization helpers", () => {
  it("verifies valid checkout and webhook HMAC signatures in constant time", () => {
    const sig = computeCheckoutSignature("order_abc", "pay_xyz", TEST_KEY_SECRET);
    expect(
      verifyCheckoutSignature({
        orderId: "order_abc",
        paymentId: "pay_xyz",
        signature: sig,
        secret: TEST_KEY_SECRET,
      }),
    ).toBe(true);

    expect(
      verifyCheckoutSignature({
        orderId: "order_abc",
        paymentId: "pay_xyz",
        signature: "0000bad",
        secret: TEST_KEY_SECRET,
      }),
    ).toBe(false);

    const raw = Buffer.from(JSON.stringify({ event: "payment.captured" }), "utf8");
    const whSig = computeWebhookSignature(raw, TEST_WEBHOOK_SECRET);
    expect(
      verifyWebhookSignature({
        rawBody: raw,
        signature: whSig,
        webhookSecret: TEST_WEBHOOK_SECRET,
      }),
    ).toBe(true);
    expect(
      verifyWebhookSignature({
        rawBody: Buffer.from(JSON.stringify({ event: "payment.failed" }), "utf8"),
        signature: whSig,
        webhookSecret: TEST_WEBHOOK_SECRET,
      }),
    ).toBe(false);
  });

  it("redacts card-like digit sequences and UPI handles from error strings", () => {
    const clean = sanitizeErrorText("Failed for 4111 1111 1111 1111 and alice@upi");
    expect(clean).not.toContain("4111 1111 1111 1111");
    expect(clean).not.toContain("alice@upi");
    expect(clean).toContain("[redacted]");
  });
});

describe("Razorpay unconfigured fallback", () => {
  beforeEach(() => {
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
  });

  it("returns 200 with configured: false on /api/payment/packs and 503 on mutating routes without blocking app boot", async () => {
    const user = await mockPrisma.user.create({
      data: { name: "Alice", email: "alice@example.com", credits: 100 },
    });
    const cookie = `token=${signAccessToken(user.id)}`;

    const packsRes = await request(app).get("/api/payment/packs");
    expect(packsRes.status).toBe(200);
    expect(packsRes.body.configured).toBe(false);
    expect(packsRes.body.keyId).toBeNull();
    expect(packsRes.body.packs).toEqual([]);

    const orderRes = await request(app)
      .post("/api/payment/create-order")
      .set(await csrfHeaders([cookie]))
      .send({ packId: "starter_19" });
    expect(orderRes.status).toBe(503);

    const verifyRes = await request(app)
      .post("/api/payment/verify")
      .set(await csrfHeaders([cookie]))
      .send({
        razorpay_order_id: "order_1",
        razorpay_payment_id: "pay_1",
        razorpay_signature: "sig",
      });
    expect(verifyRes.status).toBe(503);

    const webhookRes = await request(app)
      .post("/api/payment/webhook")
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ event: "payment.captured" }));
    expect(webhookRes.status).toBe(503);
  });
});

describe("Razorpay Credit Packs (₹19 / ₹29 / ₹39), Events, Verification, History & Webhook", () => {
  it("GET /api/payment/packs returns ₹19, ₹29, ₹39 catalog with badges and no secrets", async () => {
    const res = await request(app).get("/api/payment/packs");

    expect(res.status).toBe(200);
    expect(res.body.configured).toBe(true);
    expect(res.body.keyId).toBe(TEST_KEY_ID);
    expect(res.body.packs).toHaveLength(3);
    expect(res.body.packs.find((p) => p.id === "starter_19")).toMatchObject({
      name: "Starter Pack",
      credits: 100,
      amountInr: 19,
      amountPaise: 1900,
      currency: "INR",
    });
    expect(res.body.packs.find((p) => p.id === "standard_29")).toMatchObject({
      name: "Standard Pack",
      credits: 200,
      amountInr: 29,
      amountPaise: 2900,
      currency: "INR",
      badge: "Most Popular",
      highlight: true,
    });
    expect(res.body.packs.find((p) => p.id === "pro_39")).toMatchObject({
      name: "Pro Pack",
      credits: 350,
      amountInr: 39,
      amountPaise: 3900,
      currency: "INR",
      badge: "Best Value",
    });
    expect(JSON.stringify(res.body)).not.toContain(TEST_KEY_SECRET);
    expect(JSON.stringify(res.body)).not.toContain(TEST_WEBHOOK_SECRET);
  });

  it("POST /api/payment/create-order validates packId, ignores client amount/credits, and logs payment_initiated + payment_order_created", async () => {
    const unauth = await request(app)
      .post("/api/payment/create-order")
      .set(await csrfHeaders())
      .send({ packId: "starter_19" });
    expect(unauth.status).toBe(401);

    const user = await mockPrisma.user.create({
      data: { name: "Buyer", email: "buyer@example.com", credits: 100 },
    });
    const cookie = `token=${signAccessToken(user.id)}`;

    const invalid = await request(app)
      .post("/api/payment/create-order")
      .set(await csrfHeaders([cookie]))
      .send({ packId: "nonexistent" });
    expect(invalid.status).toBe(400);

    mockOrdersCreate.mockResolvedValueOnce({ id: "order_test_001", amount: 2900, currency: "INR" });

    const res = await request(app)
      .post("/api/payment/create-order")
      .set(await csrfHeaders([cookie]))
      .send({
        packId: "standard_29",
        amount: 1,
        amountPaise: 1,
        credits: 999999,
      });

    expect(res.status).toBe(200);
    expect(res.body.orderId).toBe("order_test_001");
    expect(res.body.amount).toBe(2900);
    expect(res.body.amountInr).toBe(29);
    expect(res.body.currency).toBe("INR");
    expect(res.body.keyId).toBe(TEST_KEY_ID);
    expect(res.body.pack.credits).toBe(200);
    expect(res.body.event).toMatchObject({
      event: "payment_order_created",
      user_id: user.id,
      pack_id: "standard_29",
      pack_name: "Standard Pack",
      amount_inr: 29,
      amount_paise: 2900,
      currency: "INR",
      credits_added: 200,
      razorpay_order_id: "order_test_001",
      razorpay_payment_id: null,
      status: "created",
    });
    expect(res.body.event.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    expect(mockOrdersCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 2900,
        currency: "INR",
      }),
    );

    const savedPayment = await mockPrisma.paymentTransaction.findUnique({
      where: { razorpayOrderId: "order_test_001" },
    });
    expect(savedPayment).toMatchObject({
      userId: user.id,
      planId: "standard_29",
      packName: "Standard Pack",
      amountPaise: 2900,
      currency: "INR",
      creditsToGrant: 200,
      status: "created",
      lastEvent: "payment_order_created",
    });

    const events = await mockPrisma.paymentEvent.findMany({ where: { userId: user.id } });
    expect(events.map((e) => e.eventName)).toEqual([
      "payment_initiated",
      "payment_order_created",
    ]);
  });

  it("POST /api/payment/verify credits user once, records payment_succeeded event, and prevents double-credit on retries/webhook", async () => {
    const user = await mockPrisma.user.create({
      data: { name: "Buyer", email: "buyer@example.com", credits: 100 },
    });
    const cookie = `token=${signAccessToken(user.id)}`;

    await mockPrisma.paymentTransaction.create({
      data: {
        userId: user.id,
        planId: "pro_39",
        packName: "Pro Pack",
        amountPaise: 3900,
        currency: "INR",
        creditsToGrant: 350,
        razorpayOrderId: "order_pro_39_1",
        status: "created",
      },
    });

    const paymentId = "pay_pro_39_1";
    const signature = computeCheckoutSignature("order_pro_39_1", paymentId, TEST_KEY_SECRET);

    const firstRes = await request(app)
      .post("/api/payment/verify")
      .set(await csrfHeaders([cookie]))
      .send({
        razorpay_order_id: "order_pro_39_1",
        razorpay_payment_id: paymentId,
        razorpay_signature: signature,
      });

    expect(firstRes.status).toBe(200);
    expect(firstRes.body).toMatchObject({
      verified: true,
      alreadyProcessed: false,
      credits: 450,
      creditsAdded: 350,
      amountInr: 39,
      amountPaise: 3900,
      currency: "INR",
      packId: "pro_39",
      packName: "Pro Pack",
      status: "paid",
      orderId: "order_pro_39_1",
      paymentId,
    });
    expect(firstRes.body.event).toMatchObject({
      event: "payment_succeeded",
      user_id: user.id,
      pack_id: "pro_39",
      pack_name: "Pro Pack",
      amount_inr: 39,
      amount_paise: 3900,
      currency: "INR",
      credits_added: 350,
      razorpay_order_id: "order_pro_39_1",
      razorpay_payment_id: paymentId,
      status: "paid",
    });

    // Duplicate verify -> idempotent, NO double-credit
    const dupRes = await request(app)
      .post("/api/payment/verify")
      .set(await csrfHeaders([cookie]))
      .send({
        razorpay_order_id: "order_pro_39_1",
        razorpay_payment_id: paymentId,
        razorpay_signature: signature,
      });

    expect(dupRes.status).toBe(200);
    expect(dupRes.body.verified).toBe(true);
    expect(dupRes.body.alreadyProcessed).toBe(true);
    expect(dupRes.body.credits).toBe(450);
    expect(dupRes.body.creditsAdded).toBe(0);

    // Subsequent webhook -> idempotent, NO double-credit
    const webhookBody = JSON.stringify({
      event: "payment.captured",
      payload: { payment: { entity: { id: paymentId, order_id: "order_pro_39_1" } } },
    });
    const webhookRes = await request(app)
      .post("/api/payment/webhook")
      .set("Content-Type", "application/json")
      .set("x-razorpay-signature", computeWebhookSignature(webhookBody, TEST_WEBHOOK_SECRET))
      .send(webhookBody);

    expect(webhookRes.status).toBe(200);
    expect((await mockPrisma.user.findUnique({ where: { id: user.id } })).credits).toBe(450);

    const txns = await mockPrisma.creditTransaction.findMany({ where: { userId: user.id } });
    expect(txns).toHaveLength(1);
    expect(txns[0].amount).toBe(350);

    const succeededEvents = await mockPrisma.paymentEvent.findMany({
      where: { userId: user.id, eventName: "payment_succeeded" },
    });
    expect(succeededEvents).toHaveLength(1);
  });

  it("POST /api/payment/event records payment_cancelled and payment_failed without modifying paid orders or leaking sensitive data", async () => {
    const user = await mockPrisma.user.create({
      data: { name: "Cancel User", email: "cancel@example.com", credits: 100 },
    });
    const other = await mockPrisma.user.create({
      data: { name: "Other", email: "other@example.com", credits: 100 },
    });
    const cookie = `token=${signAccessToken(user.id)}`;

    await mockPrisma.paymentTransaction.create({
      data: {
        userId: user.id,
        planId: "starter_19",
        packName: "Starter Pack",
        amountPaise: 1900,
        currency: "INR",
        creditsToGrant: 100,
        razorpayOrderId: "order_cancel_1",
        status: "created",
      },
    });

    // Another user cannot update this order
    const forbidden = await request(app)
      .post("/api/payment/event")
      .set(await csrfHeaders([`token=${signAccessToken(other.id)}`]))
      .send({ razorpay_order_id: "order_cancel_1", status: "cancelled" });
    expect(forbidden.status).toBe(403);

    const cancelRes = await request(app)
      .post("/api/payment/event")
      .set(await csrfHeaders([cookie]))
      .send({ razorpay_order_id: "order_cancel_1", status: "cancelled" });

    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.event).toMatchObject({
      event: "payment_cancelled",
      user_id: user.id,
      pack_id: "starter_19",
      amount_inr: 19,
      amount_paise: 1900,
      currency: "INR",
      credits_added: 0,
      razorpay_order_id: "order_cancel_1",
      status: "cancelled",
      error_code: "USER_CANCELLED",
    });

    // Failure event with sensitive-looking details gets redacted
    const failRes = await request(app)
      .post("/api/payment/event")
      .set(await csrfHeaders([cookie]))
      .send({
        razorpay_order_id: "order_cancel_1",
        razorpay_payment_id: "pay_fail_1",
        status: "failed",
        error_code: "BAD_REQUEST_ERROR",
        error_reason: "Payment failed for card 4111 1111 1111 1111 and user@upi",
      });
    expect(failRes.status).toBe(200);
    expect(failRes.body.event.event).toBe("payment_failed");
    expect(failRes.body.event.error_reason).not.toContain("4111 1111 1111 1111");
    expect(failRes.body.event.error_reason).not.toContain("user@upi");

    // Paid order cannot be downgraded
    await mockPrisma.paymentTransaction.create({
      data: {
        userId: user.id,
        planId: "starter_19",
        packName: "Starter Pack",
        amountPaise: 1900,
        currency: "INR",
        creditsToGrant: 100,
        razorpayOrderId: "order_already_paid",
        razorpayPaymentId: "pay_already_paid",
        status: "paid",
      },
    });
    const downgradeRes = await request(app)
      .post("/api/payment/event")
      .set(await csrfHeaders([cookie]))
      .send({ razorpay_order_id: "order_already_paid", status: "cancelled" });
    expect(downgradeRes.status).toBe(200);
    expect(downgradeRes.body.recorded).toBe(false);
    expect(downgradeRes.body.status).toBe("paid");
  });

  it("GET /api/payment/history returns only the authenticated user's payments newest-first with legacy pack labels", async () => {
    const user = await mockPrisma.user.create({
      data: { name: "Hist User", email: "hist@example.com", credits: 200 },
    });
    const other = await mockPrisma.user.create({
      data: { name: "Other", email: "other-h@example.com", credits: 100 },
    });

    await mockPrisma.paymentTransaction.create({
      data: {
        userId: user.id,
        planId: "starter",
        amountPaise: 1900,
        creditsToGrant: 100,
        razorpayOrderId: "order_old",
        razorpayPaymentId: "pay_old",
        status: "paid",
        createdAt: new Date("2026-12-01T10:00:00Z"),
      },
    });
    await mockPrisma.paymentTransaction.create({
      data: {
        userId: user.id,
        planId: "standard_29",
        packName: "Standard Pack",
        amountPaise: 2900,
        creditsToGrant: 200,
        razorpayOrderId: "order_new",
        status: "cancelled",
        createdAt: new Date("2026-12-10T10:00:00Z"),
      },
    });
    await mockPrisma.paymentTransaction.create({
      data: {
        userId: other.id,
        planId: "pro_39",
        packName: "Pro Pack",
        amountPaise: 3900,
        creditsToGrant: 350,
        razorpayOrderId: "order_other",
        status: "paid",
      },
    });

    const unauth = await request(app).get("/api/payment/history");
    expect(unauth.status).toBe(401);

    const res = await request(app)
      .get("/api/payment/history")
      .set("Cookie", [`token=${signAccessToken(user.id)}`]);

    expect(res.status).toBe(200);
    expect(res.body.payments).toHaveLength(2);
    expect(res.body.payments[0]).toMatchObject({
      packId: "standard_29",
      packName: "Standard Pack",
      amountInr: 29,
      amountPaise: 2900,
      currency: "INR",
      credits: 200,
      status: "cancelled",
      razorpayOrderId: "order_new",
      razorpayPaymentId: null,
    });
    expect(res.body.payments[1]).toMatchObject({
      packId: "starter",
      packName: "Starter Pack",
      amountInr: 19,
      credits: 100,
      status: "paid",
      razorpayPaymentId: "pay_old",
    });
  });

  it("POST /api/payment/webhook credits user once when called first and subsequent /verify does not double-credit", async () => {
    const user = await mockPrisma.user.create({
      data: { name: "Webhook User", email: "wh@example.com", credits: 50 },
    });
    const cookie = `token=${signAccessToken(user.id)}`;

    await mockPrisma.paymentTransaction.create({
      data: {
        userId: user.id,
        planId: "starter_19",
        packName: "Starter Pack",
        amountPaise: 1900,
        creditsToGrant: 100,
        razorpayOrderId: "order_wh_1",
        status: "created",
      },
    });

    const paymentId = "pay_wh_1";
    const webhookBody = JSON.stringify({
      event: "payment.captured",
      payload: { payment: { entity: { id: paymentId, order_id: "order_wh_1" } } },
    });
    const webhookSig = computeWebhookSignature(webhookBody, TEST_WEBHOOK_SECRET);

    const wh1 = await request(app)
      .post("/api/payment/webhook")
      .set("Content-Type", "application/json")
      .set("x-razorpay-signature", webhookSig)
      .send(webhookBody);
    expect(wh1.status).toBe(200);

    const wh2 = await request(app)
      .post("/api/payment/webhook")
      .set("Content-Type", "application/json")
      .set("x-razorpay-signature", webhookSig)
      .send(webhookBody);
    expect(wh2.status).toBe(200);

    const sig = computeCheckoutSignature("order_wh_1", paymentId, TEST_KEY_SECRET);
    const verifyRes = await request(app)
      .post("/api/payment/verify")
      .set(await csrfHeaders([cookie]))
      .send({
        razorpay_order_id: "order_wh_1",
        razorpay_payment_id: paymentId,
        razorpay_signature: sig,
      });

    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.alreadyProcessed).toBe(true);
    expect(verifyRes.body.credits).toBe(150);
  });

  it("rejects invalid signatures on /verify and /webhook with 400 and records payment_failed", async () => {
    const user = await mockPrisma.user.create({
      data: { name: "Careful User", email: "careful@example.com", credits: 100 },
    });
    const cookie = `token=${signAccessToken(user.id)}`;

    await mockPrisma.paymentTransaction.create({
      data: {
        userId: user.id,
        planId: "starter_19",
        packName: "Starter Pack",
        amountPaise: 1900,
        creditsToGrant: 100,
        razorpayOrderId: "order_bad_sig",
        status: "created",
      },
    });

    const badVerify = await request(app)
      .post("/api/payment/verify")
      .set(await csrfHeaders([cookie]))
      .send({
        razorpay_order_id: "order_bad_sig",
        razorpay_payment_id: "pay_fake_1",
        razorpay_signature: "deadbeef".repeat(8),
      });
    expect(badVerify.status).toBe(400);

    const badWebhook = await request(app)
      .post("/api/payment/webhook")
      .set("Content-Type", "application/json")
      .set("x-razorpay-signature", "deadbeef".repeat(8))
      .send(
        JSON.stringify({
          event: "payment.captured",
          payload: { payment: { entity: { id: "pay_fake_1", order_id: "order_bad_sig" } } },
        }),
      );
    expect(badWebhook.status).toBe(400);

    expect((await mockPrisma.user.findUnique({ where: { id: user.id } })).credits).toBe(100);
    const payment = await mockPrisma.paymentTransaction.findUnique({
      where: { razorpayOrderId: "order_bad_sig" },
    });
    expect(payment.status).toBe("failed");
    expect(payment.errorCode).toBe("INVALID_SIGNATURE");
  });

  it("prevents another user from verifying someone else's order (403)", async () => {
    const owner = await mockPrisma.user.create({
      data: { name: "Owner", email: "owner@example.com", credits: 100 },
    });
    const other = await mockPrisma.user.create({
      data: { name: "Other", email: "other@example.com", credits: 100 },
    });

    await mockPrisma.paymentTransaction.create({
      data: {
        userId: owner.id,
        planId: "starter_19",
        packName: "Starter Pack",
        amountPaise: 1900,
        creditsToGrant: 100,
        razorpayOrderId: "order_owner_only",
        status: "created",
      },
    });

    const sig = computeCheckoutSignature("order_owner_only", "pay_owner_1", TEST_KEY_SECRET);
    const res = await request(app)
      .post("/api/payment/verify")
      .set(await csrfHeaders([`token=${signAccessToken(other.id)}`]))
      .send({
        razorpay_order_id: "order_owner_only",
        razorpay_payment_id: "pay_owner_1",
        razorpay_signature: sig,
      });

    expect(res.status).toBe(403);
    expect((await mockPrisma.user.findUnique({ where: { id: owner.id } })).credits).toBe(100);
    expect((await mockPrisma.user.findUnique({ where: { id: other.id } })).credits).toBe(100);
  });

  it("credits a valid payment on an order previously marked failed, and rejects duplicate/mismatched payment IDs with 409", async () => {
    const user = await mockPrisma.user.create({
      data: { name: "Retry User", email: "retry@example.com", credits: 100 },
    });
    const cookie = `token=${signAccessToken(user.id)}`;

    await mockPrisma.paymentTransaction.create({
      data: {
        userId: user.id,
        planId: "starter_19",
        packName: "Starter Pack",
        amountPaise: 1900,
        creditsToGrant: 100,
        razorpayOrderId: "order_retry_1",
        status: "failed",
      },
    });

    const sig1 = computeCheckoutSignature("order_retry_1", "pay_retry_ok", TEST_KEY_SECRET);
    const retryRes = await request(app)
      .post("/api/payment/verify")
      .set(await csrfHeaders([cookie]))
      .send({
        razorpay_order_id: "order_retry_1",
        razorpay_payment_id: "pay_retry_ok",
        razorpay_signature: sig1,
      });

    expect(retryRes.status).toBe(200);
    expect(retryRes.body.credits).toBe(200);
    expect(retryRes.body.creditsAdded).toBe(100);

    const mismatchSig = computeCheckoutSignature("order_retry_1", "pay_other_99", TEST_KEY_SECRET);
    const mismatchRes = await request(app)
      .post("/api/payment/verify")
      .set(await csrfHeaders([cookie]))
      .send({
        razorpay_order_id: "order_retry_1",
        razorpay_payment_id: "pay_other_99",
        razorpay_signature: mismatchSig,
      });
    expect(mismatchRes.status).toBe(409);

    await mockPrisma.paymentTransaction.create({
      data: {
        userId: user.id,
        planId: "starter_19",
        packName: "Starter Pack",
        amountPaise: 1900,
        creditsToGrant: 100,
        razorpayOrderId: "order_dup_payid",
        status: "created",
      },
    });
    const dupPayIdSig = computeCheckoutSignature("order_dup_payid", "pay_retry_ok", TEST_KEY_SECRET);
    const dupPayIdRes = await request(app)
      .post("/api/payment/verify")
      .set(await csrfHeaders([cookie]))
      .send({
        razorpay_order_id: "order_dup_payid",
        razorpay_payment_id: "pay_retry_ok",
        razorpay_signature: dupPayIdSig,
      });
    expect(dupPayIdRes.status).toBe(409);

    expect((await mockPrisma.user.findUnique({ where: { id: user.id } })).credits).toBe(200);
  });

  it("returns 502 with a clear message when Razorpay rejects API credentials (401)", async () => {
    const user = await mockPrisma.user.create({
      data: { name: "Auth Fail User", email: "authfail@example.com", credits: 100 },
    });
    const cookie = `token=${signAccessToken(user.id)}`;

    mockOrdersCreate.mockRejectedValueOnce({ statusCode: 401, error: { description: "Authentication failed" } });

    const res = await request(app)
      .post("/api/payment/create-order")
      .set(await csrfHeaders([cookie]))
      .send({ packId: "starter_19" });

    expect(res.status).toBe(502);
    expect(res.body.message).toMatch(/authentication failed/i);

    const failEvents = await mockPrisma.paymentEvent.findMany({
      where: { userId: user.id, eventName: "payment_failed" },
    });
    expect(failEvents).toHaveLength(1);
    expect(failEvents[0].errorCode).toBe("AUTH_FAILED");
  });
});

describe("Payment audit trail", () => {
  async function seed(extra = {}) {
    const user = await mockPrisma.user.create({
      data: { name: "Audit", email: "audit@example.com", credits: 100 },
    });
    await mockPrisma.paymentTransaction.create({
      data: {
        userId: user.id,
        planId: "starter_19",
        amountPaise: 1900,
        creditsToGrant: 100,
        razorpayOrderId: "order_audit",
        ...extra,
      },
    });
    return user;
  }

  function webhook(path, body, eventId) {
    const raw = JSON.stringify(body);
    return request(app)
      .post(path)
      .set("Content-Type", "application/json")
      .set("x-razorpay-event-id", eventId)
      .set("x-razorpay-signature", computeWebhookSignature(raw, TEST_WEBHOOK_SECRET))
      .send(raw);
  }

  const orderPaid = (amount) => ({
    event: "order.paid",
    payload: {
      order: { entity: { id: "order_audit" } },
      payment: { entity: { id: "pay_audit", order_id: "order_audit", amount } },
    },
  });

  it("credits once on order.paid at /api/payments/webhook and ignores a redelivered event id", async () => {
    const user = await seed();

    expect((await webhook("/api/payments/webhook", orderPaid(1900), "evt_1")).status).toBe(200);
    const again = await webhook("/api/payments/webhook", orderPaid(1900), "evt_1");
    expect(again.body.duplicate).toBe(true);

    expect((await mockPrisma.user.findUnique({ where: { id: user.id } })).credits).toBe(200);
    const events = await mockPrisma.paymentEvent.findMany({ where: { userId: user.id } });
    expect(events.filter((e) => e.eventName === "payment_webhook_verified")).toHaveLength(1);
  });

  it("does not grant credits when the captured amount differs from the order", async () => {
    const user = await seed();

    await webhook("/api/payments/webhook", orderPaid(100), "evt_2");

    expect((await mockPrisma.user.findUnique({ where: { id: user.id } })).credits).toBe(100);
  });

  it("keeps a failed attempt, with email and reason, when order creation fails", async () => {
    const user = await mockPrisma.user.create({
      data: { name: "Down", email: "down@example.com", credits: 100 },
    });
    mockOrdersCreate.mockRejectedValueOnce(new Error("network down"));

    const res = await request(app)
      .post("/api/payment/create-order")
      .set(await csrfHeaders([`token=${signAccessToken(user.id)}`]))
      .send({ packId: "starter_19" });

    expect(res.status).toBe(500);
    const [row] = await mockPrisma.paymentTransaction.findMany({ where: { userId: user.id } });
    expect(row).toMatchObject({ status: "failed", email: "down@example.com" });
    expect(row.failureReason).toBeTruthy();
  });
});
