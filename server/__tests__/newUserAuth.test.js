import request from "supertest";
import { rateLimit } from "express-rate-limit";
import express from "express";
import cookieParser from "cookie-parser";
import csurf from "csurf";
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

const mockVerifyIdToken = jest.fn();
jest.unstable_mockModule("firebase-admin/app", () => ({
  initializeApp: jest.fn(),
  cert: jest.fn(),
  getApps: jest.fn(() => [{}]),
}));
jest.unstable_mockModule("firebase-admin/auth", () => ({
  getAuth: jest.fn(() => ({ verifyIdToken: mockVerifyIdToken })),
}));

const { googleAuth, demoAuth, refreshAuth, normalizePrivateKey } = await import(
  "../controllers/auth.controller.js"
);
const { getCsrfCookieOptions } = await import("../middleware/csrf.js");
const { DEFAULT_INITIAL_CREDITS } = await import("../utils/referral.js");

// Generous: only here so the test routes mirror production (every auth route is rate limited)
const testLimiter = rateLimit({ windowMs: 60 * 1000, limit: 100000, standardHeaders: false, legacyHeaders: false });

const app = express();
app.use(cookieParser());
app.use(csurf({ cookie: getCsrfCookieOptions() }));
app.use(express.json());
app.get("/api/csrf-token", testLimiter, (req, res) => res.json({ csrfToken: req.csrfToken() }));
app.post("/api/auth/google", testLimiter, googleAuth);
app.post("/api/auth/demo", testLimiter, demoAuth);
app.post("/api/auth/refresh", testLimiter, refreshAuth);
app.use((err, _req, res, next) => {
  if (err.code === "EBADCSRFTOKEN") return res.status(403).json({ message: "Invalid CSRF token." });
  return next(err);
});

async function csrfHeaders(cookies = []) {
  const res = await request(app).get("/api/csrf-token").set("Cookie", cookies);
  const csrfCookies = (res.headers["set-cookie"] || []).map((c) => c.split(";")[0]);
  return { Cookie: [...cookies, ...csrfCookies], "x-csrf-token": res.body.csrfToken };
}

const cookieMap = (res) =>
  Object.fromEntries(
    (res.headers["set-cookie"] || []).map((h) => {
      const [pair] = h.split(";");
      const i = pair.indexOf("=");
      return [pair.slice(0, i), pair.slice(i + 1)];
    }),
  );

const signIn = async (body = { idToken: "valid" }) =>
  request(app).post("/api/auth/google").set(await csrfHeaders()).send(body);

const googleIdentity = (over = {}) => ({
  email: "new.user@example.com",
  email_verified: true,
  uid: "uid-new",
  name: "New User",
  ...over,
});

const ORIGINAL_ADMIN_EMAILS = process.env.ADMIN_EMAILS;
const ORIGINAL_DEFAULT_ADMINS = process.env.DEFAULT_ADMIN_EMAILS;

beforeAll(() => {
  process.env.JWT_SECRET = "test-new-user-secret";
});

beforeEach(() => {
  mockPrisma.__reset();
  jest.restoreAllMocks();
  mockVerifyIdToken.mockReset();
  delete process.env.ADMIN_EMAILS;
  delete process.env.DEFAULT_ADMIN_EMAILS;
});

afterAll(() => {
  if (ORIGINAL_ADMIN_EMAILS === undefined) delete process.env.ADMIN_EMAILS;
  else process.env.ADMIN_EMAILS = ORIGINAL_ADMIN_EMAILS;
  if (ORIGINAL_DEFAULT_ADMINS !== undefined) process.env.DEFAULT_ADMIN_EMAILS = ORIGINAL_DEFAULT_ADMINS;
});

describe("new user creation", () => {
  it("creates an active 'user' with the default credits, a referral code and session cookies", async () => {
    mockVerifyIdToken.mockResolvedValue(
      googleIdentity({ email: "  New.User@Example.COM " }),
    );

    const res = await signIn();

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      email: "new.user@example.com",
      role: "user",
      credits: DEFAULT_INITIAL_CREDITS,
      referralBonusGranted: false,
    });
    expect(DEFAULT_INITIAL_CREDITS).toBe(100);

    const stored = await mockPrisma.user.findUnique({ where: { id: res.body.id } });
    expect(stored.isActive).toBe(true);
    expect(stored.referralCode).toMatch(/^[A-Z2-9]{8}$/);

    const grants = await mockPrisma.creditTransaction.findMany({ where: { userId: stored.id } });
    expect(grants).toHaveLength(1);
    expect(grants[0]).toMatchObject({ transactionType: "initial_grant", amount: DEFAULT_INITIAL_CREDITS });

    const setCookie = res.headers["set-cookie"].join("\n");
    expect(setCookie).toMatch(/token=[^;]+;.*Path=\/;.*HttpOnly/);
    expect(setCookie).toMatch(/refreshToken=[^;]+;.*Path=\/;.*HttpOnly/);
  });

  it("finds the existing account again when the same email signs in with different casing", async () => {
    mockVerifyIdToken.mockResolvedValue(googleIdentity());
    const first = await signIn();
    mockVerifyIdToken.mockResolvedValue(googleIdentity({ email: "NEW.USER@example.com", uid: "uid-new" }));
    const second = await signIn();

    expect(second.status).toBe(200);
    expect(second.body.id).toBe(first.body.id);
    expect(await mockPrisma.user.findMany({})).toHaveLength(1);
  });

  it("recovers from the P2002 race by returning the account the other request created", async () => {
    mockVerifyIdToken.mockResolvedValue(googleIdentity());
    const existing = await mockPrisma.user.create({
      data: { name: "New User", email: "new.user@example.com", firebaseUid: "uid-new" },
    });

    // Our lookup ran before the other request committed
    jest.spyOn(mockPrisma.user, "findFirst").mockResolvedValueOnce(null);

    const res = await signIn();

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(existing.id);
    expect(res.body.referralBonusGranted).toBe(false);
    expect(await mockPrisma.user.findMany({})).toHaveLength(1);
  });

  it("creates exactly one account for simultaneous sign-ins (double click)", async () => {
    mockVerifyIdToken.mockResolvedValue(googleIdentity());
    const headers = await csrfHeaders();

    const results = await Promise.all(
      [1, 2, 3].map(() =>
        request(app).post("/api/auth/google").set(headers).send({ idToken: "valid" }),
      ),
    );

    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    expect(await mockPrisma.user.findMany({})).toHaveLength(1);
  });

  it("treats a P2002 on the demo account the same way", async () => {
    const existing = await mockPrisma.user.create({
      data: { name: "Alex Rivera", email: "demo@prepwise.ai" },
    });
    jest.spyOn(mockPrisma.user, "findFirst").mockResolvedValueOnce(null);

    const res = await request(app).post("/api/auth/demo").set(await csrfHeaders()).send({});

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(existing.id);
  });
});

describe("referral codes never block signup", () => {
  const referrerWith = (referralCodeExpiresAt, over = {}) =>
    mockPrisma.user.create({
      data: {
        name: "Referrer",
        email: "referrer@example.com",
        referralCode: "REFCODE1",
        referralCodeExpiresAt,
        ...over,
      },
    });

  it.each([
    ["unknown", "NOSUCH12"],
    ["malformed", "!!"],
    ["not a string", 12345],
  ])("ignores a %s code", async (_label, code) => {
    mockVerifyIdToken.mockResolvedValue(googleIdentity());
    const res = await signIn({ idToken: "valid", referralCode: code });
    expect(res.status).toBe(200);
    expect(res.body.credits).toBe(DEFAULT_INITIAL_CREDITS);
    expect(res.body.referralBonusGranted).toBe(false);
  });

  it("ignores an expired code and leaves the referrer untouched", async () => {
    const referrer = await referrerWith(new Date(Date.now() - 60_000));
    mockVerifyIdToken.mockResolvedValue(googleIdentity());

    const res = await signIn({ idToken: "valid", referralCode: "REFCODE1" });

    expect(res.status).toBe(200);
    expect(res.body.referralBonusGranted).toBe(false);
    const after = await mockPrisma.user.findUnique({ where: { id: referrer.id } });
    expect(after.credits).toBe(referrer.credits);
    expect(after.referralCode).toBe("REFCODE1");
  });

  it("ignores a code owned by the same email (self-referral)", async () => {
    await referrerWith(new Date(Date.now() + 60_000), { email: "new.user@example.com", firebaseUid: null });
    mockVerifyIdToken.mockResolvedValue(googleIdentity({ uid: "another-uid" }));

    // The email already exists, so this is a login, not a signup
    const res = await signIn({ idToken: "valid", referralCode: "REFCODE1" });
    expect(res.status).toBe(200);
    expect(res.body.referralBonusGranted).toBe(false);
  });

  it("still creates the account when the referral step itself blows up", async () => {
    const referrer = await referrerWith(new Date(Date.now() + 60_000));
    mockVerifyIdToken.mockResolvedValue(googleIdentity());
    // 1st transaction creates the account, 2nd is the referral step
    const realTransaction = mockPrisma.$transaction;
    let calls = 0;
    jest.spyOn(mockPrisma, "$transaction").mockImplementation((fn) => {
      calls += 1;
      if (calls === 2) return Promise.reject(new Error("db hiccup"));
      return realTransaction(fn);
    });
    jest.spyOn(console, "warn").mockImplementation(() => {});

    const res = await signIn({ idToken: "valid", referralCode: "REFCODE1" });

    expect(res.status).toBe(200);
    expect(res.body.credits).toBe(DEFAULT_INITIAL_CREDITS);
    expect(res.body.referralBonusGranted).toBe(false);
    const after = await mockPrisma.user.findUnique({ where: { id: referrer.id } });
    expect(after.referralCount ?? 0).toBe(0);
    expect(after.credits).toBe(referrer.credits);
  });

  it("grants the bonus for a valid code", async () => {
    await referrerWith(new Date(Date.now() + 60_000));
    mockVerifyIdToken.mockResolvedValue(googleIdentity());
    const res = await signIn({ idToken: "valid", referralCode: "refcode1" });
    expect(res.status).toBe(200);
    expect(res.body.referralBonusGranted).toBe(true);
    expect(res.body.credits).toBe(DEFAULT_INITIAL_CREDITS + 200);
  });
});

describe("ADMIN_EMAILS", () => {
  it("grants admin to a new user, case-insensitively", async () => {
    process.env.ADMIN_EMAILS = " Boss@Example.com , other@example.com";
    mockVerifyIdToken.mockResolvedValue(googleIdentity({ email: "boss@example.com", uid: "uid-boss" }));
    const res = await signIn();
    expect(res.body.role).toBe("admin");
  });

  it("promotes a returning user who was added to ADMIN_EMAILS later", async () => {
    mockVerifyIdToken.mockResolvedValue(googleIdentity());
    expect((await signIn()).body.role).toBe("user");

    process.env.ADMIN_EMAILS = "new.user@example.com";
    const again = await signIn();
    expect(again.body.role).toBe("admin");
  });

  it("does not demote a superadmin and does not promote anyone else", async () => {
    process.env.ADMIN_EMAILS = "someone@example.com";
    await mockPrisma.user.create({
      data: { name: "Root", email: "root@example.com", role: "superadmin", firebaseUid: "uid-root" },
    });
    mockVerifyIdToken.mockResolvedValue(googleIdentity({ email: "root@example.com", uid: "uid-root" }));
    expect((await signIn()).body.role).toBe("superadmin");

    mockVerifyIdToken.mockResolvedValue(googleIdentity());
    expect((await signIn()).body.role).toBe("user");
  });
});

describe("token verification errors", () => {
  it("returns 400 for a missing token", async () => {
    const res = await signIn({});
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/missing sign-in token/i);
  });

  it("returns a clear 401 for an expired token", async () => {
    mockVerifyIdToken.mockRejectedValue(Object.assign(new Error("expired"), { code: "auth/id-token-expired" }));
    const res = await signIn();
    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/expired/i);
  });

  it("returns 401 for a malformed token", async () => {
    mockVerifyIdToken.mockRejectedValue(Object.assign(new Error("bad"), { code: "auth/argument-error" }));
    expect((await signIn()).status).toBe(401);
  });

  it.each(["app/network-error", "app/invalid-credential", "ENOTFOUND"])(
    "returns 503, not 401, when Firebase itself is unreachable (%s)",
    async (code) => {
      mockVerifyIdToken.mockRejectedValue(Object.assign(new Error("down"), { code }));
      const res = await signIn();
      expect(res.status).toBe(503);
      expect(res.body.message).toMatch(/temporarily unavailable/i);
    },
  );

  it("returns 400 when the Google account has no email", async () => {
    mockVerifyIdToken.mockResolvedValue({ uid: "x", email_verified: true });
    const res = await signIn();
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/email address/i);
  });

  it("returns 401 with a clear message for an unverified email", async () => {
    mockVerifyIdToken.mockResolvedValue(googleIdentity({ email_verified: false }));
    const res = await signIn();
    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/not verified/i);
    expect(await mockPrisma.user.findMany({})).toHaveLength(0);
  });

  it("returns 503 instead of 500 when the database is unreachable", async () => {
    mockVerifyIdToken.mockResolvedValue(googleIdentity());
    jest.spyOn(mockPrisma.user, "findFirst").mockRejectedValue(Object.assign(new Error("db"), { code: "P1001" }));
    jest.spyOn(console, "error").mockImplementation(() => {});
    expect((await signIn()).status).toBe(503);
  });
});

describe("normalizePrivateKey", () => {
  const pem = "-----BEGIN PRIVATE KEY-----\nABC\n-----END PRIVATE KEY-----";

  it("turns literal \\n into newlines", () => {
    expect(normalizePrivateKey(pem.replace(/\n/g, "\\n"))).toBe(pem);
  });

  it("strips quotes left by env files and Docker", () => {
    expect(normalizePrivateKey(`"${pem.replace(/\n/g, "\\n")}"`)).toBe(pem);
    expect(normalizePrivateKey(`'${pem}'`)).toBe(pem);
  });

  it("returns an empty string for missing values", () => {
    expect(normalizePrivateKey(undefined)).toBe("");
  });
});

describe("deactivated accounts", () => {
  it("blocks sign-in with 403, a clear message and cleared cookies", async () => {
    await mockPrisma.user.create({
      data: { name: "Banned", email: "new.user@example.com", firebaseUid: "uid-new", isActive: false },
    });
    mockVerifyIdToken.mockResolvedValue(googleIdentity());

    const res = await signIn();

    expect(res.status).toBe(403);
    expect(res.body.message).toBe("This account has been deactivated.");
    const cleared = res.headers["set-cookie"].join("\n");
    expect(cleared).toMatch(/token=;/);
    expect(cleared).toMatch(/refreshToken=;/);
    expect(await mockPrisma.refreshToken.findMany({})).toHaveLength(0);
  });

  it("blocks the demo account too", async () => {
    await mockPrisma.user.create({
      data: { name: "Alex", email: "demo@prepwise.ai", isActive: false },
    });
    const res = await request(app).post("/api/auth/demo").set(await csrfHeaders()).send({});
    expect(res.status).toBe(403);
    expect(res.headers["set-cookie"].join("\n")).toMatch(/refreshToken=;/);
  });
});

describe("CSRF before sign-in", () => {
  it.each(["/api/auth/google", "/api/auth/demo", "/api/auth/refresh"])(
    "%s needs a CSRF token and accepts one fetched from /api/csrf-token",
    async (path) => {
      const blocked = await request(app).post(path).send({});
      expect(blocked.status).toBe(403);
      expect(blocked.body.message).toBe("Invalid CSRF token.");

      const allowed = await request(app).post(path).set(await csrfHeaders()).send({});
      expect(allowed.status).not.toBe(403);
    },
  );
});

describe("session refresh", () => {
  it("rotates the refresh token, issues a valid access token and rejects reuse of the old one", async () => {
    mockVerifyIdToken.mockResolvedValue(googleIdentity());
    const login = await signIn();
    const first = cookieMap(login);

    const refreshed = await request(app)
      .post("/api/auth/refresh")
      .set(await csrfHeaders([`refreshToken=${first.refreshToken}`]))
      .send();

    expect(refreshed.status).toBe(200);
    expect(refreshed.body.id).toBe(login.body.id);
    const second = cookieMap(refreshed);
    expect(second.refreshToken).toBeTruthy();
    expect(second.refreshToken).not.toBe(first.refreshToken);
    expect(jwt.verify(second.token, process.env.JWT_SECRET)).toMatchObject({
      userId: login.body.id,
      type: "access",
    });

    const reuse = await request(app)
      .post("/api/auth/refresh")
      .set(await csrfHeaders([`refreshToken=${first.refreshToken}`]))
      .send();
    expect(reuse.status).toBe(401);
  });

  it("returns 403 and clears cookies when the account was deactivated after sign-in", async () => {
    mockVerifyIdToken.mockResolvedValue(googleIdentity());
    const login = await signIn();
    await mockPrisma.user.update({ where: { id: login.body.id }, data: { isActive: false } });

    const res = await request(app)
      .post("/api/auth/refresh")
      .set(await csrfHeaders([`refreshToken=${cookieMap(login).refreshToken}`]))
      .send();

    expect(res.status).toBe(403);
    expect(res.body.message).toBe("This account has been deactivated.");
    expect(res.headers["set-cookie"].join("\n")).toMatch(/refreshToken=;/);
  });
});
