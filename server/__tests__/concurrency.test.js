import crypto from "crypto";
import request from "supertest";
import { jest } from "@jest/globals";
import { createMockPrisma } from "./helpers/mockPrisma.js";

const mockPrisma = createMockPrisma();
const mockCheckDatabaseHealth = jest.fn(async () => ({ ok: true }));

jest.unstable_mockModule("../config/prisma.js", () => ({
  default: mockPrisma,
  prisma: mockPrisma,
  connectDB: jest.fn(),
  disconnectDB: jest.fn(),
  checkDatabaseHealth: mockCheckDatabaseHealth,
}));

const mockVerifyIdToken = jest.fn();
jest.unstable_mockModule("firebase-admin/app", () => ({
  initializeApp: jest.fn(),
  cert: jest.fn(),
  getApps: jest.fn(() => [{}]),
}));
jest.unstable_mockModule("firebase-admin/auth", () => ({
  getAuth: jest.fn(() => ({ verifyIdToken: mockVerifyIdToken })),
}));

const mockAskAi = jest.fn();
jest.unstable_mockModule("../services/openRouter.service.js", () => ({
  askAi: mockAskAi,
  transcribeAudio: jest.fn(async () => ""),
  parseAiJson: (rawText) => JSON.parse(String(rawText || "{}")),
}));

const { createApp } = await import("../app.js");
const { authLimiter, aiLimiter, readLimiter, sessionLimiter } = await import(
  "../middleware/rateLimiter.js"
);
const { genAccessToken } = await import("../config/token.js");
const { resetHealthCache } = await import("../routers/health.route.js");

const ORIG_ENV = {
  JWT_SECRET: process.env.JWT_SECRET,
  TRUST_PROXY_HOPS: process.env.TRUST_PROXY_HOPS,
  FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID,
  FIREBASE_CLIENT_EMAIL: process.env.FIREBASE_CLIENT_EMAIL,
  FIREBASE_PRIVATE_KEY: process.env.FIREBASE_PRIVATE_KEY,
  RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID,
  RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET,
};

function parseCookies(res) {
  const out = {};
  for (const h of res.headers["set-cookie"] || []) {
    const [pair] = h.split(";");
    const idx = pair.indexOf("=");
    if (idx > 0) out[pair.slice(0, idx)] = pair.slice(idx + 1);
  }
  return out;
}

async function fetchCsrf(app, ip, extraCookies = []) {
  const res = await request(app)
    .get("/api/csrf-token")
    .set("X-Forwarded-For", ip)
    .set("Cookie", extraCookies);
  const cookies = parseCookies(res);
  return {
    cookies: [...extraCookies, ...(cookies._csrf ? [`_csrf=${cookies._csrf}`] : [])],
    csrfToken: res.body.csrfToken,
  };
}

describe("Concurrency & Race-Condition Suite", () => {
  beforeAll(() => {
    process.env.JWT_SECRET = "test-concurrency-secret";
    process.env.TRUST_PROXY_HOPS = "1";
    process.env.FIREBASE_PROJECT_ID = "test-project";
    process.env.FIREBASE_CLIENT_EMAIL = "test@test.iam.gserviceaccount.com";
    process.env.FIREBASE_PRIVATE_KEY =
      "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQDTEST\n-----END PRIVATE KEY-----";
  });

  beforeEach(() => {
    mockPrisma.__reset();
    mockVerifyIdToken.mockReset();
    mockAskAi.mockReset();
    resetHealthCache();
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
  });

  afterAll(() => {
    for (const [k, v] of Object.entries(ORIG_ENV)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  describe("Simultaneous logins across distinct client IPs", () => {
    it.each([2, 10, 50])(
      "handles %i users logging in at the exact same moment with zero false 429s or 500s",
      async (count) => {
        const app = createApp();

        mockVerifyIdToken.mockImplementation(async (token) => {
          const idx = token.replace("token-", "");
          return {
            uid: `concurrent-uid-${idx}`,
            email: `user${idx}@example.com`,
            email_verified: true,
            name: `Concurrent User ${idx}`,
          };
        });

        const csrfList = await Promise.all(
          Array.from({ length: count }, (_, i) => {
            const ip = `198.51.${Math.floor(i / 250) + 1}.${(i % 250) + 1}`;
            authLimiter.resetKey?.(ip);
            readLimiter.resetKey?.(ip);
            return fetchCsrf(app, ip).then((c) => ({ ip, ...c }));
          }),
        );

        const responses = await Promise.all(
          csrfList.map((ctx, i) =>
            request(app)
              .post("/api/auth/google")
              .set("X-Forwarded-For", ctx.ip)
              .set("Cookie", ctx.cookies)
              .set("x-csrf-token", ctx.csrfToken)
              .send({ idToken: `token-${i}` }),
          ),
        );

        expect(responses.every((r) => r.status === 200)).toBe(true);
        expect(responses.some((r) => r.status === 429 || r.status >= 500)).toBe(false);

        const uniqueEmails = new Set(responses.map((r) => r.body.email));
        expect(uniqueEmails.size).toBe(count);
        expect(responses.every((r) => r.body.credits === 100)).toBe(true);
      },
    );
  });

  describe("Shared-IP burst isolation", () => {
    it("rate-limits a single noisy IP on failed auth bursts without impacting other IPs", async () => {
      const app = createApp();
      const noisyIp = "203.0.113.210";
      const healthyIp = "203.0.113.211";
      authLimiter.resetKey?.(noisyIp);
      authLimiter.resetKey?.(healthyIp);

      mockVerifyIdToken.mockImplementation(async (token) => {
        if (token === "bad-token") {
          const err = new Error("bad token");
          err.code = "auth/argument-error";
          throw err;
        }
        return {
          uid: "healthy-uid",
          email: "healthy@example.com",
          email_verified: true,
          name: "Healthy User",
        };
      });

      const badCsrfs = await Promise.all(
        Array.from({ length: 24 }, () => fetchCsrf(app, noisyIp)),
      );
      const noisyResults = await Promise.all(
        badCsrfs.map((ctx) =>
          request(app)
            .post("/api/auth/google")
            .set("X-Forwarded-For", noisyIp)
            .set("Cookie", ctx.cookies)
            .set("x-csrf-token", ctx.csrfToken)
            .send({ idToken: "bad-token" }),
        ),
      );

      const ok401s = noisyResults.filter((r) => r.status === 401).length;
      const blocked429s = noisyResults.filter((r) => r.status === 429).length;
      expect(ok401s).toBe(20);
      expect(blocked429s).toBe(4);

      // Healthy IP logs in immediately without interference
      const healthyCsrf = await fetchCsrf(app, healthyIp);
      const healthyRes = await request(app)
        .post("/api/auth/google")
        .set("X-Forwarded-For", healthyIp)
        .set("Cookie", healthyCsrf.cookies)
        .set("x-csrf-token", healthyCsrf.csrfToken)
        .send({ idToken: "good-token" });
      expect(healthyRes.status).toBe(200);
    });
  });

  describe("Double-click & duplicate in-flight request idempotency", () => {
    it("deduplicates 5 simultaneous signup requests for the same new user without P2002 crashes", async () => {
      const app = createApp();
      const ip = "203.0.113.215";
      authLimiter.resetKey?.(ip);

      mockVerifyIdToken.mockResolvedValue({
        uid: "double-click-uid",
        email: "doubleclick@example.com",
        email_verified: true,
        name: "Double Clicker",
      });

      // Yield briefly inside user.create so multiple concurrent requests race on creation
      const origCreate = mockPrisma.user.create;
      jest.spyOn(mockPrisma.user, "create").mockImplementation(async (args) => {
        await new Promise((r) => setTimeout(r, 15));
        return origCreate(args);
      });

      const csrfs = await Promise.all(Array.from({ length: 5 }, () => fetchCsrf(app, ip)));
      const results = await Promise.all(
        csrfs.map((ctx) =>
          request(app)
            .post("/api/auth/google")
            .set("X-Forwarded-For", ip)
            .set("Cookie", ctx.cookies)
            .set("x-csrf-token", ctx.csrfToken)
            .send({ idToken: "valid-token" }),
        ),
      );

      expect(results.every((r) => r.status === 200)).toBe(true);
      const userIds = new Set(results.map((r) => r.body.id));
      expect(userIds.size).toBe(1);
      expect(results.every((r) => r.body.credits === 100)).toBe(true);

      const dbUsers = await mockPrisma.user.findMany({ where: { email: "doubleclick@example.com" } });
      expect(dbUsers).toHaveLength(1);
      expect(dbUsers[0].credits).toBe(100);
    });

    it("deduplicates concurrent generate-question double-clicks with the same requestId (deducts 50 credits once)", async () => {
      const app = createApp();
      const ip = "203.0.113.216";
      const user = await mockPrisma.user.create({
        data: { name: "Interviewee", email: "gen-race@example.com", credits: 100 },
      });
      aiLimiter.resetKey?.(`user:${user.id}`);

      const accessToken = genAccessToken(user.id, "user");
      mockAskAi.mockImplementation(async () => {
        await new Promise((r) => setTimeout(r, 25));
        return JSON.stringify([
          "Tell me about your work on React.",
          "How do you handle state management?",
          "Describe a scaling bottleneck you resolved.",
          "How do you design idempotent APIs?",
          "Explain PostgreSQL transaction isolation.",
        ]);
      });

      const requestId = crypto.randomUUID();
      const csrfs = await Promise.all(
        Array.from({ length: 3 }, () => fetchCsrf(app, ip, [`token=${accessToken}`])),
      );

      const results = await Promise.all(
        csrfs.map((ctx) =>
          request(app)
            .post("/api/interview/generate-question")
            .set("X-Forwarded-For", ip)
            .set("Cookie", ctx.cookies)
            .set("x-csrf-token", ctx.csrfToken)
            .send({
              role: "Backend Engineer",
              experience: "3 years",
              mode: "Technical",
              requestId,
            }),
        ),
      );

      expect(results.every((r) => r.status === 200)).toBe(true);
      const interviewIds = new Set(results.map((r) => r.body.interviewId));
      expect(interviewIds.size).toBe(1);

      const updatedUser = await mockPrisma.user.findUnique({ where: { id: user.id } });
      expect(updatedUser.credits).toBe(50);
    });

    it("keeps concurrent submit-answer calls for the same question consistent without 500s", async () => {
      const app = createApp();
      const ip = "203.0.113.217";
      const user = await mockPrisma.user.create({
        data: { name: "Answerer", email: "ans-race@example.com", credits: 100 },
      });
      aiLimiter.resetKey?.(`user:${user.id}`);

      const interview = await mockPrisma.interview.create({
        data: {
          userId: user.id,
          role: "Backend Engineer",
          experienceLevel: "3 years",
          interviewType: "Technical",
          totalQuestions: 1,
        },
      });
      await mockPrisma.question.create({
        data: {
          interviewId: interview.id,
          questionText: "What is idempotency?",
          difficulty: "easy",
          timeLimit: 60,
          questionOrder: 0,
          category: "Technical",
        },
      });

      mockAskAi.mockImplementation(async () => {
        await new Promise((r) => setTimeout(r, 20));
        return JSON.stringify({
          confidence: 8,
          communication: 8,
          correctness: 9,
          relevance: 9,
          completeness: 8,
          finalScore: 8,
          feedback: "Clear answer",
          strengths: ["Accurate"],
          weaknesses: [],
          suggestions: [],
          suggestedAnswer: "Idempotency guarantees repeat calls produce the same state.",
        });
      });

      const accessToken = genAccessToken(user.id, "user");
      const csrfs = await Promise.all(
        Array.from({ length: 3 }, () => fetchCsrf(app, ip, [`token=${accessToken}`])),
      );

      const results = await Promise.all(
        csrfs.map((ctx) =>
          request(app)
            .post("/api/interview/submit-answer")
            .set("X-Forwarded-For", ip)
            .set("Cookie", ctx.cookies)
            .set("x-csrf-token", ctx.csrfToken)
            .send({
              interviewId: interview.id,
              questionIndex: 0,
              answer: "An operation that can be repeated safely.",
              timeTaken: 15,
            }),
        ),
      );

      const statuses = results.map((r) => r.status).sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409, 409]);
      expect(results.some((r) => r.status >= 500)).toBe(false);
      const savedAnswers = await mockPrisma.answer.findMany({ where: { userId: user.id } });
      expect(savedAnswers).toHaveLength(1);
    });

    it("credits a verified Razorpay order exactly once across concurrent verify requests", async () => {
      process.env.RAZORPAY_KEY_ID = "rzp_test_key";
      process.env.RAZORPAY_KEY_SECRET = "rzp_test_secret";

      const app = createApp();
      const ip = "203.0.113.218";
      const user = await mockPrisma.user.create({
        data: { name: "Payer", email: "pay-race@example.com", credits: 100 },
      });
      sessionLimiter.resetKey?.(`user:${user.id}`);

      const orderId = "order_concurrent_123";
      const paymentId = "pay_concurrent_456";
      await mockPrisma.paymentTransaction.create({
        data: {
          userId: user.id,
          planId: "starter",
          amountPaise: 14900,
          creditsToGrant: 200,
          razorpayOrderId: orderId,
          status: "created",
        },
      });

      const signature = crypto
        .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
        .update(`${orderId}|${paymentId}`)
        .digest("hex");

      const accessToken = genAccessToken(user.id, "user");
      const csrfs = await Promise.all(
        Array.from({ length: 3 }, () => fetchCsrf(app, ip, [`token=${accessToken}`])),
      );

      const results = await Promise.all(
        csrfs.map((ctx) =>
          request(app)
            .post("/api/payment/verify")
            .set("X-Forwarded-For", ip)
            .set("Cookie", ctx.cookies)
            .set("x-csrf-token", ctx.csrfToken)
            .send({
              razorpay_order_id: orderId,
              razorpay_payment_id: paymentId,
              razorpay_signature: signature,
            }),
        ),
      );

      expect(results.every((r) => r.status === 200 && r.body.verified === true)).toBe(true);
      const totalAdded = results.reduce((sum, r) => sum + Number(r.body.creditsAdded || 0), 0);
      expect(totalAdded).toBe(200);

      const updatedUser = await mockPrisma.user.findUnique({ where: { id: user.id } });
      expect(updatedUser.credits).toBe(300);
    });
  });

  describe("Mixed traffic burst (reads + health + slow AI calls)", () => {
    it("serves concurrent browsing reads and /api/health without starvation during slow AI calls", async () => {
      const app = createApp();
      const user = await mockPrisma.user.create({
        data: { name: "Mixed User", email: "mixed@example.com", credits: 500 },
      });
      const accessToken = genAccessToken(user.id, "user");
      aiLimiter.resetKey?.(`user:${user.id}`);
      readLimiter.resetKey?.(`user:${user.id}`);

      mockAskAi.mockImplementation(async () => {
        await new Promise((r) => setTimeout(r, 150));
        return JSON.stringify([
          "Q1", "Q2", "Q3", "Q4", "Q5",
        ]);
      });

      const aiCsrfs = await Promise.all(
        Array.from({ length: 3 }, (_, idx) =>
          fetchCsrf(app, `203.0.113.22${idx}`, [`token=${accessToken}`]),
        ),
      );

      const start = Date.now();
      const aiPromises = aiCsrfs.map((ctx, idx) =>
        request(app)
          .post("/api/interview/generate-question")
          .set("X-Forwarded-For", `203.0.113.22${idx}`)
          .set("Cookie", ctx.cookies)
          .set("x-csrf-token", ctx.csrfToken)
          .send({
            role: "Frontend Engineer",
            experience: "2 years",
            mode: "Technical",
            requestId: crypto.randomUUID(),
          }),
      );

      const readStart = Date.now();
      const readPromises = Array.from({ length: 15 }, (_, idx) => {
        const path =
          idx % 3 === 0
            ? "/api/user/current-user"
            : idx % 3 === 1
              ? "/api/interview/dashboard"
              : "/api/interview/history";
        return request(app)
          .get(path)
          .set("X-Forwarded-For", `203.0.113.23${idx % 5}`)
          .set("Cookie", [`token=${accessToken}`]);
      });
      const healthPromises = Array.from({ length: 5 }, (_, idx) =>
        request(app).get("/api/health").set("X-Forwarded-For", `203.0.113.24${idx}`),
      );

      const [readResults, healthResults] = await Promise.all([
        Promise.all(readPromises),
        Promise.all(healthPromises),
      ]);
      const readsElapsedMs = Date.now() - readStart;

      const aiResults = await Promise.all(aiPromises);
      expect(Date.now() - start).toBeGreaterThanOrEqual(140);

      expect(readResults.every((r) => r.status === 200)).toBe(true);
      expect(healthResults.every((r) => r.status === 200 && r.body.status === "healthy")).toBe(true);
      expect(aiResults.every((r) => r.status === 200)).toBe(true);
      expect(readsElapsedMs).toBeLessThan(1000);
    });
  });
});
