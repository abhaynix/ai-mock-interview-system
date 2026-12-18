import { jest } from "@jest/globals";
import { createMockPrisma } from "./helpers/mockPrisma.js";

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
  it("puts every endpoint that calls an AI provider on aiLimiter", () => {
    expect(limiterOf(interviewRouter, "post", "/resume")).toBe(aiLimiter);
    expect(limiterOf(interviewRouter, "post", "/generate-question")).toBe(aiLimiter);
    expect(limiterOf(interviewRouter, "post", "/submit-answer")).toBe(aiLimiter);
    expect(limiterOf(interviewRouter, "post", "/transcribe")).toBe(aiLimiter);
    expect(limiterOf(resumeRouter, "post", "/analyze")).toBe(aiLimiter);
    expect(limiterOf(userRouter, "post", "/profile/resume")).toBe(aiLimiter);
  });

  it("puts browsing and passive reads on readLimiter", () => {
    expect(limiterOf(interviewRouter, "get", "/history")).toBe(readLimiter);
    expect(limiterOf(interviewRouter, "get", "/dashboard")).toBe(readLimiter);
    expect(limiterOf(interviewRouter, "get", "/:id")).toBe(readLimiter);
    expect(limiterOf(userRouter, "get", "/current-user")).toBe(readLimiter);
    expect(limiterOf(userRouter, "get", "/referrals")).toBe(readLimiter);
    expect(limiterOf(userRouter, "post", "/activity")).toBe(readLimiter);
    expect(limiterOf(paymentRouter, "get", "/packs")).toBe(readLimiter);
  });

  it("leaves account, payment and finish actions on sessionLimiter", () => {
    expect(limiterOf(interviewRouter, "post", "/finish")).toBe(sessionLimiter);
    expect(limiterOf(userRouter, "put", "/profile")).toBe(sessionLimiter);
    expect(limiterOf(userRouter, "delete", "/account")).toBe(sessionLimiter);
    expect(limiterOf(userRouter, "post", "/referral-code")).toBe(sessionLimiter);
    expect(limiterOf(paymentRouter, "post", "/create-order")).toBe(sessionLimiter);
    expect(limiterOf(paymentRouter, "post", "/verify")).toBe(sessionLimiter);
  });
});
