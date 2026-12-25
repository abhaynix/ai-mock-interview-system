import request from "supertest";
import express from "express";
import cookieParser from "cookie-parser";
import csurf from "csurf";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { rateLimit } from "express-rate-limit";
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

const mockDeleteUser = jest.fn();
jest.unstable_mockModule("firebase-admin/app", () => ({
  initializeApp: jest.fn(),
  cert: jest.fn(),
  getApps: jest.fn(() => [{}]),
}));
jest.unstable_mockModule("firebase-admin/auth", () => ({
  getAuth: jest.fn(() => ({ verifyIdToken: jest.fn(), deleteUser: mockDeleteUser })),
}));

const userRouter = (await import("../routers/user.route.js")).default;
const { refreshAuth } = await import("../controllers/auth.controller.js");
const { sessionLimiter } = await import("../middleware/rateLimiter.js");
const { getCsrfCookieOptions } = await import("../middleware/csrf.js");
const { recordActivity, getUserActivity, resetPresenceStore } = await import(
  "../services/presence.service.js"
);

// Generous: only here so the test routes mirror production (every auth route is rate limited)
const testLimiter = rateLimit({ windowMs: 60 * 1000, limit: 100000, standardHeaders: false, legacyHeaders: false });

const app = express();
app.use(cookieParser());
app.use(csurf({ cookie: getCsrfCookieOptions() }));
app.use(express.json());
app.get("/api/csrf-token", testLimiter, (req, res) => res.json({ csrfToken: req.csrfToken() }));
app.post("/api/auth/refresh", testLimiter, refreshAuth);
app.use("/api/user", userRouter);
app.use((err, _req, res, next) => {
  if (err.code === "EBADCSRFTOKEN") return res.status(403).json({ message: "Invalid CSRF token." });
  return next(err);
});

async function csrfHeaders(cookies = []) {
  const res = await request(app).get("/api/csrf-token").set("Cookie", cookies);
  const csrfCookies = (res.headers["set-cookie"] || []).map((c) => c.split(";")[0]);
  return { Cookie: [...cookies, ...csrfCookies], "x-csrf-token": res.body.csrfToken };
}

const accessCookie = (userId, role = "user") =>
  `token=${jwt.sign({ userId, role, type: "access" }, process.env.JWT_SECRET)}`;
const refreshCookie = (userId) =>
  `refreshToken=${jwt.sign({ userId, role: "user", type: "refresh", jti: crypto.randomUUID() }, process.env.JWT_SECRET)}`;
const hash = (t) => crypto.createHash("sha256").update(t.split("=")[1]).digest("hex");

const del = async (cookies, body) =>
  request(app)
    .delete("/api/user/account")
    .set(await csrfHeaders(cookies))
    .send(body);

async function seedUser(over = {}) {
  const user = await mockPrisma.user.create({
    data: { name: "Leaver", email: "leaver@example.com", firebaseUid: "uid-leaver", ...over },
  });
  const refresh = refreshCookie(user.id);
  await mockPrisma.refreshToken.create({
    data: { userId: user.id, tokenHash: hash(refresh), expiresAt: new Date(Date.now() + 86400000) },
  });
  await mockPrisma.interview.create({
    data: { userId: user.id, role: "Dev", experienceLevel: "Fresher", interviewType: "Technical" },
  });
  await mockPrisma.resume.create({
    data: { userId: user.id, originalFileName: "cv.pdf", fileType: "application/pdf", fileSize: 1, extractedText: "x" },
  });
  await mockPrisma.paymentTransaction.create({
    data: { userId: user.id, planId: "p", amountPaise: 100, creditsToGrant: 10, razorpayOrderId: `o-${user.id}` },
  });
  await mockPrisma.creditTransaction.create({
    data: { userId: user.id, amount: 100, transactionType: "initial_grant", description: "g" },
  });
  return { user, refresh };
}

beforeAll(() => {
  process.env.JWT_SECRET = "test-delete-account-secret";
});

beforeEach(() => {
  mockPrisma.__reset();
  mockDeleteUser.mockReset().mockResolvedValue(undefined);
  resetPresenceStore();
});

describe("DELETE /api/user/account", () => {
  it("has the rate limiter and authentication in front of the handler", () => {
    const layer = userRouter.stack.find((l) => l.route?.path === "/account" && l.route.methods.delete);
    expect(layer).toBeDefined();
    expect(layer.route.stack[0].handle).toBe(sessionLimiter);
    expect(layer.route.stack.length).toBe(3); // limiter, isAuth, handler
  });

  it("rejects a request without a CSRF token", async () => {
    const { user } = await seedUser();
    const res = await request(app)
      .delete("/api/user/account")
      .set("Cookie", accessCookie(user.id))
      .send({ email: "leaver@example.com" });
    expect(res.status).toBe(403);
    expect(await mockPrisma.user.findUnique({ where: { id: user.id } })).not.toBeNull();
  });

  it("returns 401 when not signed in", async () => {
    const res = await del([], { email: "leaver@example.com" });
    expect(res.status).toBe(401);
  });

  it.each([
    ["missing", {}],
    ["empty", { email: "" }],
    ["only whitespace", { email: "   " }],
    ["not a string", { email: true }],
    ["the old confirmation word", { confirmation: "DELETE" }],
  ])("returns 400 and deletes nothing when the email is %s", async (_label, body) => {
    const { user } = await seedUser();
    const res = await del([accessCookie(user.id)], body);

    expect(res.status).toBe(400);
    expect(await mockPrisma.user.findUnique({ where: { id: user.id } })).not.toBeNull();
    expect(await mockPrisma.interview.findMany({ where: { userId: user.id } })).toHaveLength(1);
    expect(mockDeleteUser).not.toHaveBeenCalled();
  });

  it("returns 400 and deletes nothing when the email does not match the signed-in account", async () => {
    const { user } = await seedUser();
    const res = await del([accessCookie(user.id)], { email: "someone-else@example.com" });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe("Email does not match your current account.");
    expect(await mockPrisma.user.findUnique({ where: { id: user.id } })).not.toBeNull();
    expect(await mockPrisma.interview.findMany({ where: { userId: user.id } })).toHaveLength(1);
    expect(mockDeleteUser).not.toHaveBeenCalled();
  });

  it("does not let one account delete itself by submitting another account's email", async () => {
    const { user } = await seedUser();
    const { user: other } = await seedUser({ email: "stayer@example.com", firebaseUid: "uid-stayer" });

    const res = await del([accessCookie(user.id)], { email: "stayer@example.com" });

    expect(res.status).toBe(400);
    expect(await mockPrisma.user.findUnique({ where: { id: user.id } })).not.toBeNull();
    expect(await mockPrisma.user.findUnique({ where: { id: other.id } })).not.toBeNull();
    expect(mockDeleteUser).not.toHaveBeenCalled();
  });

  it("ignores case and surrounding whitespace when matching the email", async () => {
    const { user } = await seedUser();
    const res = await del([accessCookie(user.id)], { email: "  Leaver@Example.COM \n" });

    expect(res.status).toBe(200);
    expect(await mockPrisma.user.findUnique({ where: { id: user.id } })).toBeNull();
  });

  it("returns 404 and clears cookies when the account no longer exists", async () => {
    const res = await del([accessCookie("11111111-1111-4111-8111-111111111111")], { email: "leaver@example.com" });
    expect(res.status).toBe(404);
    expect(res.headers["set-cookie"].join("\n")).toMatch(/token=;/);
  });

  it.each(["admin", "superadmin"])("refuses to delete a %s account", async (role) => {
    const { user } = await seedUser({ role });
    const res = await del([accessCookie(user.id, role)], { email: "leaver@example.com" });
    expect(res.status).toBe(403);
    expect(await mockPrisma.user.findUnique({ where: { id: user.id } })).not.toBeNull();
  });

  it("deletes the user and everything they own, and nothing else", async () => {
    const { user, refresh } = await seedUser();
    const { user: other } = await seedUser({ email: "stayer@example.com", firebaseUid: "uid-stayer" });
    // The leaver referred the stayer
    await mockPrisma.referral.create({
      data: { referrerUserId: user.id, referredUserId: other.id, referralCodeUsed: "ABC12345", status: "completed" },
    });
    await recordActivity(user.id, { state: "browsing", path: "/profile" });
    expect(await getUserActivity(user.id)).not.toBeNull();

    const res = await del([accessCookie(user.id), refresh], { email: "leaver@example.com" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Account deleted." });

    expect(await mockPrisma.user.findUnique({ where: { id: user.id } })).toBeNull();
    for (const model of ["refreshToken", "interview", "resume", "paymentTransaction", "creditTransaction"]) {
      expect(await mockPrisma[model].findMany({ where: { userId: user.id } })).toHaveLength(0);
    }
    expect(await mockPrisma.referral.findMany({ where: { referrerUserId: user.id } })).toHaveLength(0);
    expect(await getUserActivity(user.id)).toBeNull();
    expect(mockDeleteUser).toHaveBeenCalledWith("uid-leaver");

    // Another account is untouched
    expect(await mockPrisma.user.findUnique({ where: { id: other.id } })).not.toBeNull();
    expect(await mockPrisma.interview.findMany({ where: { userId: other.id } })).toHaveLength(1);
    expect(await mockPrisma.refreshToken.findMany({ where: { userId: other.id } })).toHaveLength(1);

    // Cookies cleared with the same attributes the session cookies were set with
    const cleared = res.headers["set-cookie"].join("\n");
    expect(cleared).toMatch(/token=;[^\n]*Path=\//);
    expect(cleared).toMatch(/refreshToken=;[^\n]*Path=\//);
    expect(cleared).toMatch(/HttpOnly/);
  });

  it("blocks the old session cookies afterwards", async () => {
    const { user, refresh } = await seedUser();
    const access = accessCookie(user.id);
    expect((await del([access, refresh], { email: "leaver@example.com" })).status).toBe(200);

    const me = await request(app).get("/api/user/current-user").set("Cookie", access);
    expect(me.status).toBe(401);

    const refreshed = await request(app)
      .post("/api/auth/refresh")
      .set(await csrfHeaders([refresh]))
      .send();
    expect(refreshed.status).toBe(401);
  });

  it("still succeeds when Firebase deletion fails or the user is already gone", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    for (const code of ["auth/user-not-found", "auth/internal-error"]) {
      mockPrisma.__reset();
      const { user } = await seedUser();
      mockDeleteUser.mockRejectedValueOnce(Object.assign(new Error("firebase"), { code }));
      const res = await del([accessCookie(user.id)], { email: "leaver@example.com" });
      expect(res.status).toBe(200);
      expect(await mockPrisma.user.findUnique({ where: { id: user.id } })).toBeNull();
    }
  });

  it("succeeds without a stored Firebase uid (demo account)", async () => {
    const { user } = await seedUser({ firebaseUid: null });
    const res = await del([accessCookie(user.id)], { email: "leaver@example.com" });
    expect(res.status).toBe(200);
    expect(mockDeleteUser).not.toHaveBeenCalled();
  });

  it("keeps every record when the transaction fails", async () => {
    const { user } = await seedUser();
    // The mock transaction client is separate from the root client, so fail the delete inside it
    const realTransaction = mockPrisma.$transaction;
    jest.spyOn(mockPrisma, "$transaction").mockImplementation((fn) =>
      realTransaction(async (tx) => {
        tx.user.delete = async () => {
          throw new Error("boom");
        };
        return fn(tx);
      }),
    );
    jest.spyOn(console, "error").mockImplementation(() => {});

    const res = await del([accessCookie(user.id)], { email: "leaver@example.com" });

    expect(res.status).toBe(500);
    expect(await mockPrisma.user.findUnique({ where: { id: user.id } })).not.toBeNull();
    expect(await mockPrisma.interview.findMany({ where: { userId: user.id } })).toHaveLength(1);
    expect(mockDeleteUser).not.toHaveBeenCalled();
  });
});
