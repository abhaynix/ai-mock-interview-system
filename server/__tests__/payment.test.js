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

describe("Razorpay crypto helpers", () => {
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
      .send({ packId: "starter" });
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

describe("Razorpay Credit Packs, Order Creation, Verification & Webhook", () => {
  it("GET /api/payment/packs returns catalog and keyId without exposing secrets", async () => {
    const res = await request(app).get("/api/payment/packs");

    expect(res.status).toBe(200);
    expect(res.body.configured).toBe(true);
    expect(res.body.keyId).toBe(TEST_KEY_ID);
    expect(res.body.packs.find((p) => p.id === "starter")).toMatchObject({
      credits: 100,
      amountPaise: 9900,
      currency: "INR",
    });
    expect(res.body.packs.find((p) => p.id === "pro")).toMatchObject({
      credits: 300,
      amountPaise: 24900,
      currency: "INR",
    });
    expect(JSON.stringify(res.body)).not.toContain(TEST_KEY_SECRET);
    expect(JSON.stringify(res.body)).not.toContain(TEST_WEBHOOK_SECRET);
  });

  it("POST /api/payment/create-order validates packId, ignores client amount/credits, and creates Payment record", async () => {
    const unauth = await request(app)
      .post("/api/payment/create-order")
      .set(await csrfHeaders())
      .send({ packId: "starter" });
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

    mockOrdersCreate.mockResolvedValueOnce({ id: "order_test_001", amount: 9900, currency: "INR" });

    const res = await request(app)
      .post("/api/payment/create-order")
      .set(await csrfHeaders([cookie]))
      .send({
        packId: "starter",
        amount: 1,
        amountPaise: 1,
        credits: 999999,
      });

    expect(res.status).toBe(200);
    expect(res.body.orderId).toBe("order_test_001");
    expect(res.body.amount).toBe(9900);
    expect(res.body.currency).toBe("INR");
    expect(res.body.keyId).toBe(TEST_KEY_ID);
    expect(res.body.pack.credits).toBe(100);

    expect(mockOrdersCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 9900,
        currency: "INR",
      }),
    );

    const savedPayment = await mockPrisma.payment.findUnique({
      where: { razorpayOrderId: "order_test_001" },
    });
    expect(savedPayment).toMatchObject({
      userId: user.id,
      packId: "starter",
      amountPaise: 9900,
      credits: 100,
      status: "created",
    });
  });

  it("POST /api/payment/verify credits user once on valid HMAC and prevents double-credit on duplicate /verify or /webhook", async () => {
    const user = await mockPrisma.user.create({
      data: { name: "Buyer", email: "buyer@example.com", credits: 100 },
    });
    const cookie = `token=${signAccessToken(user.id)}`;

    await mockPrisma.payment.create({
      data: {
        userId: user.id,
        packId: "pro",
        amountPaise: 24900,
        credits: 300,
        razorpayOrderId: "order_pro_1",
        status: "created",
      },
    });

    const paymentId = "pay_pro_1";
    const signature = computeCheckoutSignature("order_pro_1", paymentId, TEST_KEY_SECRET);

    // 1. First verify -> credits user +300 (100 -> 400)
    const firstRes = await request(app)
      .post("/api/payment/verify")
      .set(await csrfHeaders([cookie]))
      .send({
        razorpay_order_id: "order_pro_1",
        razorpay_payment_id: paymentId,
        razorpay_signature: signature,
      });

    expect(firstRes.status).toBe(200);
    expect(firstRes.body.verified).toBe(true);
    expect(firstRes.body.alreadyProcessed).toBe(false);
    expect(firstRes.body.credits).toBe(400);
    expect(firstRes.body.creditsAdded).toBe(300);

    // 2. Duplicate verify -> idempotent, NO double-credit
    const dupRes = await request(app)
      .post("/api/payment/verify")
      .set(await csrfHeaders([cookie]))
      .send({
        razorpay_order_id: "order_pro_1",
        razorpay_payment_id: paymentId,
        razorpay_signature: signature,
      });

    expect(dupRes.status).toBe(200);
    expect(dupRes.body.verified).toBe(true);
    expect(dupRes.body.alreadyProcessed).toBe(true);
    expect(dupRes.body.credits).toBe(400);
    expect(dupRes.body.creditsAdded).toBe(0);

    // 3. Subsequent Razorpay webhook for the same order -> idempotent, NO double-credit
    const webhookBody = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: paymentId,
            order_id: "order_pro_1",
          },
        },
      },
    });
    const webhookSig = computeWebhookSignature(webhookBody, TEST_WEBHOOK_SECRET);

    const webhookRes = await request(app)
      .post("/api/payment/webhook")
      .set("Content-Type", "application/json")
      .set("x-razorpay-signature", webhookSig)
      .send(webhookBody);

    expect(webhookRes.status).toBe(200);
    expect(webhookRes.body.received).toBe(true);

    const reloadedUser = await mockPrisma.user.findUnique({ where: { id: user.id } });
    expect(reloadedUser.credits).toBe(400);

    const txns = await mockPrisma.creditTransaction.findMany({ where: { userId: user.id } });
    expect(txns).toHaveLength(1);
    expect(txns[0].transactionType).toBe("credit_purchase");
    expect(txns[0].amount).toBe(300);
  });

  it("POST /api/payment/webhook credits user once when called first and subsequent /verify does not double-credit", async () => {
    const user = await mockPrisma.user.create({
      data: { name: "Webhook User", email: "wh@example.com", credits: 50 },
    });
    const cookie = `token=${signAccessToken(user.id)}`;

    await mockPrisma.payment.create({
      data: {
        userId: user.id,
        packId: "starter",
        amountPaise: 9900,
        credits: 100,
        razorpayOrderId: "order_wh_1",
        status: "created",
      },
    });

    const paymentId = "pay_wh_1";
    const webhookBody = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: paymentId,
            order_id: "order_wh_1",
          },
        },
      },
    });
    const webhookSig = computeWebhookSignature(webhookBody, TEST_WEBHOOK_SECRET);

    const wh1 = await request(app)
      .post("/api/payment/webhook")
      .set("Content-Type", "application/json")
      .set("x-razorpay-signature", webhookSig)
      .send(webhookBody);
    expect(wh1.status).toBe(200);

    // Duplicate webhook
    const wh2 = await request(app)
      .post("/api/payment/webhook")
      .set("Content-Type", "application/json")
      .set("x-razorpay-signature", webhookSig)
      .send(webhookBody);
    expect(wh2.status).toBe(200);

    // Late client /verify call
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

    const reloadedUser = await mockPrisma.user.findUnique({ where: { id: user.id } });
    expect(reloadedUser.credits).toBe(150);
  });

  it("rejects invalid signatures on /verify and /webhook with 400 and grants 0 credits", async () => {
    const user = await mockPrisma.user.create({
      data: { name: "Careful User", email: "careful@example.com", credits: 100 },
    });
    const cookie = `token=${signAccessToken(user.id)}`;

    await mockPrisma.payment.create({
      data: {
        userId: user.id,
        packId: "starter",
        amountPaise: 9900,
        credits: 100,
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

    const reloadedUser = await mockPrisma.user.findUnique({ where: { id: user.id } });
    expect(reloadedUser.credits).toBe(100);

    const payment = await mockPrisma.payment.findUnique({
      where: { razorpayOrderId: "order_bad_sig" },
    });
    expect(payment.status).toBe("created");
  });

  it("prevents another user from verifying someone else's order (403)", async () => {
    const owner = await mockPrisma.user.create({
      data: { name: "Owner", email: "owner@example.com", credits: 100 },
    });
    const other = await mockPrisma.user.create({
      data: { name: "Other", email: "other@example.com", credits: 100 },
    });

    await mockPrisma.payment.create({
      data: {
        userId: owner.id,
        packId: "starter",
        amountPaise: 9900,
        credits: 100,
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

    await mockPrisma.payment.create({
      data: {
        userId: user.id,
        packId: "starter",
        amountPaise: 9900,
        credits: 100,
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

    // Different payment ID against already-paid order -> 409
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

    // Same payment ID reused against a different order -> 409 (P2002)
    await mockPrisma.payment.create({
      data: {
        userId: user.id,
        packId: "starter",
        amountPaise: 9900,
        credits: 100,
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
      .send({ packId: "starter" });

    expect(res.status).toBe(502);
    expect(res.body.message).toMatch(/authentication failed/i);
  });
});
