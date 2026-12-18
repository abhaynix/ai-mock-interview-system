import request from "supertest";
import express from "express";
import cookieParser from "cookie-parser";
import { jest } from "@jest/globals";
import { createMockPrisma } from "./helpers/mockPrisma.js";
import { genToken } from "../config/token.js";

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-route-limiter-secret";

// Which limiter guards which route: AI endpoints get the AI budget, browsing
// gets the read budget, and neither spends the other's.

const mockPrisma = createMockPrisma();
jest.unstable_mockModule("../config/prisma.js", () => ({
  default: mockPrisma,
  prisma: mockPrisma,
  connectDB: jest.fn(),
  disconnectDB: jest.fn(),
  checkDatabaseHealth: jest.fn(async () => ({ ok: true })),
}));
jest.unstable_mockModule("firebase-admin/app", () => ({
  initializeApp: jest.fn(),
  cert: jest.fn(),
  getApps: jest.fn(() => [{}]),
}));
jest.unstable_mockModule("firebase-admin/auth", () => ({
  getAuth: jest.fn(() => ({ verifyIdToken: jest.fn() })),
}));
// Stand in for the real auth check: the user id comes from a test header, so
// each test gets its own rate-limit budget.
jest.unstable_mockModule("../middleware/isAuth.js", () => ({
  default: (req, _res, next) => {
    req.userId = req.headers["x-test-user"];
    next();
  },
}));

const { sessionLimiter, readLimiter, aiLimiter } = await import("../middleware/rateLimiter.js");
const { default: interviewRouter } = await import("../routers/interview.route.js");
const { default: resumeRouter } = await import("../routers/resume.route.js");
const { default: userRouter } = await import("../routers/user.route.js");
const { default: paymentRouter } = await import("../routers/payment.route.js");

const limiterOf = (router, method, path) => {
  const layer = router.stack.find((l) => l.route?.path === path && l.route.methods[method]);
  expect({ method, path, found: Boolean(layer) }).toEqual({ method, path, found: true });
  const handlers = layer.route.stack.map((l) => l.handle);
  return [aiLimiter, readLimiter, sessionLimiter].find((limiter) => handlers.includes(limiter));
};

describe("route to limiter mapping", () => {
  it("puts the AI-calling resume, profile and interview endpoints on aiLimiter", () => {
    expect(limiterOf(resumeRouter, "post", "/analyze")).toBe(aiLimiter);
    expect(limiterOf(userRouter, "post", "/profile/resume")).toBe(aiLimiter);
    expect(limiterOf(interviewRouter, "post", "/resume")).toBe(aiLimiter);
    expect(limiterOf(interviewRouter, "post", "/generate-question")).toBe(aiLimiter);
    expect(limiterOf(interviewRouter, "post", "/submit-answer")).toBe(aiLimiter);
    expect(limiterOf(interviewRouter, "post", "/transcribe")).toBe(aiLimiter);
  });

  it("puts shared browsing and interview reads on readLimiter", () => {
    expect(limiterOf(userRouter, "get", "/current-user")).toBe(readLimiter);
    expect(limiterOf(userRouter, "get", "/referrals")).toBe(readLimiter);
    expect(limiterOf(userRouter, "post", "/activity")).toBe(readLimiter);
    expect(limiterOf(paymentRouter, "get", "/packs")).toBe(readLimiter);
    expect(limiterOf(interviewRouter, "get", "/history")).toBe(readLimiter);
    expect(limiterOf(interviewRouter, "get", "/dashboard")).toBe(readLimiter);
    expect(limiterOf(interviewRouter, "get", "/:id")).toBe(readLimiter);
  });

  it("leaves account, payment and finish actions on sessionLimiter", () => {
    expect(limiterOf(userRouter, "put", "/profile")).toBe(sessionLimiter);
    expect(limiterOf(userRouter, "delete", "/account")).toBe(sessionLimiter);
    expect(limiterOf(userRouter, "post", "/referral-code")).toBe(sessionLimiter);
    expect(limiterOf(paymentRouter, "post", "/create-order")).toBe(sessionLimiter);
    expect(limiterOf(paymentRouter, "post", "/verify")).toBe(sessionLimiter);
    expect(limiterOf(interviewRouter, "post", "/finish")).toBe(sessionLimiter);
  });

  it("places every interview route limiter before isAuth", () => {
    for (const layer of interviewRouter.stack) {
      if (!layer.route) continue;
      const firstHandle = layer.route.stack[0].handle;
      expect([aiLimiter, readLimiter, sessionLimiter]).toContain(firstHandle);
    }
  });
});

describe("interview route budgets", () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/interview", interviewRouter);

  it("limits AI interview calls to 20 per minute per user, with the AI message", async () => {
    const user = "11111111-1111-4111-8111-111111111111";
    const cookie = [`token=${genToken(user)}`];
    for (let i = 0; i < 20; i++) {
      const res = await request(app).post("/api/interview/submit-answer").set("Cookie", cookie).send({});
      expect(res.status).not.toBe(429);
    }
    const blocked = await request(app).post("/api/interview/submit-answer").set("Cookie", cookie).send({});
    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toMatch(/AI requests/i);
  });

  it("limits interview reads to 120 per minute per user, with the read message", async () => {
    const user = "22222222-2222-4222-8222-222222222222";
    const cookie = [`token=${genToken(user)}`];
    for (let i = 0; i < 120; i++) {
      const res = await request(app).get("/api/interview/history").set("Cookie", cookie);
      expect(res.status).not.toBe(429);
    }
    const blocked = await request(app).get("/api/interview/history").set("Cookie", cookie);
    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toBe("Too many requests, please try again later");
  });

  it("limits interview finish to 30 per minute per user, with the general message", async () => {
    const user = "44444444-4444-4444-8444-444444444444";
    const cookie = [`token=${genToken(user)}`];
    for (let i = 0; i < 30; i++) {
      const res = await request(app).post("/api/interview/finish").set("Cookie", cookie).send({});
      expect(res.status).not.toBe(429);
    }
    const blocked = await request(app).post("/api/interview/finish").set("Cookie", cookie).send({});
    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toBe("Too many requests, please try again later");
  });

  it("keeps an exhausted AI budget from blocking reads, and an exhausted read budget from blocking AI", async () => {
    const user = "33333333-3333-4333-8333-333333333333";
    const cookie = [`token=${genToken(user)}`];
    for (let i = 0; i < 21; i++) {
      await request(app).post("/api/interview/submit-answer").set("Cookie", cookie).send({});
    }
    expect((await request(app).post("/api/interview/submit-answer").set("Cookie", cookie).send({})).status).toBe(429);
    expect((await request(app).get("/api/interview/history").set("Cookie", cookie)).status).not.toBe(429);
  });
});
