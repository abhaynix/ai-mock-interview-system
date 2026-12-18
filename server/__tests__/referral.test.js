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
  getAuth: jest.fn(() => ({
    verifyIdToken: mockVerifyIdToken,
  })),
}));

const { googleAuth } = await import("../controllers/auth.controller.js");
const userRouter = (await import("../routers/user.route.js")).default;
const {
  getCsrfCookieOptions,
} = await import("../middleware/csrf.js");
const {
  generateReferralCode,
  normalizeReferralCode,
  isSelfReferral,
  REFERRAL_BONUS_CREDITS,
  DEFAULT_INITIAL_CREDITS,
} = await import("../utils/referral.js");

// Generous: only here so the test routes mirror production (every auth route is rate limited)
const testLimiter = rateLimit({ windowMs: 60 * 1000, limit: 100000, standardHeaders: false, legacyHeaders: false });

const app = express();
app.use(cookieParser());
app.use(csurf({ cookie: getCsrfCookieOptions() }));
app.use(express.json());
app.get("/api/csrf-token", testLimiter, (req, res) => {
  res.status(200).json({ csrfToken: req.csrfToken() });
});
app.post("/api/auth/google", testLimiter, googleAuth);
app.use("/api/user", userRouter);
app.use((err, _req, res, next) => {
  if (err.code === "EBADCSRFTOKEN") {
    return res.status(403).json({ message: "Invalid CSRF token." });
  }
  return next(err);
});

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

beforeAll(() => {
  process.env.JWT_SECRET = "test-referral-secret-123";
});

beforeEach(() => {
  mockPrisma.__reset();
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

describe("Referral helpers", () => {
  it("generates 8-character URL-safe alphanumeric codes", () => {
    const code = generateReferralCode();
    expect(code).toMatch(/^[A-Z0-9]{8}$/);
  });

  it("normalizes valid referral codes and rejects malformed or non-string values", () => {
    expect(normalizeReferralCode("  ABCD1234  ")).toBe("ABCD1234");
    expect(normalizeReferralCode("")).toBeNull();
    expect(normalizeReferralCode("ab")).toBeNull();
    expect(normalizeReferralCode("bad code!")).toBeNull();
    expect(normalizeReferralCode({ $ne: null })).toBeNull();
    expect(normalizeReferralCode(12345678)).toBeNull();
  });

  it("detects self-referrals case-insensitively", () => {
    expect(isSelfReferral("Alice@Example.com", "alice@example.com")).toBe(true);
    expect(isSelfReferral("alice@example.com", "bob@example.com")).toBe(false);
  });
});

describe("POST /api/user/referral-code & GET /api/user/current-user", () => {
  it("requires authentication", async () => {
    const res = await request(app)
      .post("/api/user/referral-code")
      .set(await csrfHeaders());
    expect(res.status).toBe(401);
  });

  it("requires authentication for GET /api/user/referrals (no public referral data)", async () => {
    const res = await request(app).get("/api/user/referrals");
    expect(res.status).toBe(401);
    expect(res.body.referralCode).toBeUndefined();
  });

  it("rejects deactivated users with 401", async () => {
    const user = await mockPrisma.user.create({
      data: { name: "Inactive", email: "inactive@example.com", isActive: false },
    });

    const res = await request(app)
      .post("/api/user/referral-code")
      .set(await csrfHeaders([`token=${signAccessToken(user.id)}`]));

    expect(res.status).toBe(401);
  });

  it("generates a referral code once and returns the exact same code on repeat calls", async () => {
    const user = await mockPrisma.user.create({
      data: { name: "Alice", email: "alice@example.com", isActive: true },
    });
    const cookie = `token=${signAccessToken(user.id)}`;

    const beforeRes = await request(app)
      .get("/api/user/current-user")
      .set("Cookie", [cookie]);
    expect(beforeRes.status).toBe(200);
    expect(beforeRes.body.referralCode).toBeNull();
    expect(beforeRes.body.referralCount).toBe(0);

    const firstRes = await request(app)
      .post("/api/user/referral-code")
      .set(await csrfHeaders([cookie]));
    expect(firstRes.status).toBe(200);
    expect(firstRes.body.referralCode).toMatch(/^[A-Z0-9]{8}$/);
    expect(firstRes.body.referralCount).toBe(0);

    const secondRes = await request(app)
      .post("/api/user/referral-code")
      .set(await csrfHeaders([cookie]));
    expect(secondRes.status).toBe(200);
    expect(secondRes.body.referralCode).toBe(firstRes.body.referralCode);
    expect(secondRes.body.referralCount).toBe(0);

    const afterRes = await request(app)
      .get("/api/user/current-user")
      .set("Cookie", [cookie]);
    expect(afterRes.status).toBe(200);
    expect(afterRes.body.referralCode).toBe(firstRes.body.referralCode);
    expect(afterRes.body.referralCount).toBe(0);
  });
});

describe("POST /api/auth/google referral credit bonus", () => {
  it("grants +200 bonus credits to both the new user and the referrer, sets referredById, and increments referrer referralCount", async () => {
    const referrer = await mockPrisma.user.create({
      data: {
        name: "Referrer",
        email: "referrer@example.com",
        credits: 100,
        referralCode: "FRIEND88",
        referralCount: 0,
        isActive: true,
      },
    });

    mockVerifyIdToken.mockResolvedValue({
      email: "newfriend@example.com",
      email_verified: true,
      uid: "fb-new-friend",
      name: "New Friend",
      picture: "https://example.com/friend.png",
    });

    const res = await request(app)
      .post("/api/auth/google")
      .set(await csrfHeaders())
      .send({
        idToken: "valid-token",
        referralCode: "  FRIEND88  ",
        bonusCredits: 999999,
        credits: 999999,
      });

    expect(res.status).toBe(200);
    expect(res.body.credits).toBe(DEFAULT_INITIAL_CREDITS + REFERRAL_BONUS_CREDITS);
    expect(res.body.referralBonusGranted).toBe(true);

    const createdUser = await mockPrisma.user.findUnique({ where: { id: res.body.id } });
    expect(createdUser.referredById).toBe(referrer.id);
    expect(createdUser.credits).toBe(300);

    const updatedReferrer = await mockPrisma.user.findUnique({ where: { id: referrer.id } });
    expect(updatedReferrer.referralCount).toBe(1);
    expect(updatedReferrer.credits).toBe(100 + REFERRAL_BONUS_CREDITS);

    const newUserTxns = await mockPrisma.creditTransaction.findMany({
      where: { userId: createdUser.id },
    });
    expect(newUserTxns).toHaveLength(2);
    expect(newUserTxns.find((t) => t.transactionType === "initial_grant")?.amount).toBe(100);
    expect(newUserTxns.find((t) => t.transactionType === "referral_bonus")?.amount).toBe(200);

    const referrerTxns = await mockPrisma.creditTransaction.findMany({
      where: { userId: referrer.id },
    });
    expect(referrerTxns).toHaveLength(1);
    expect(referrerTxns[0].transactionType).toBe("referral_bonus");
    expect(referrerTxns[0].amount).toBe(200);
    expect(referrerTxns[0].idempotencyKey).toBe(`referrer-bonus:${referrer.id}:${createdUser.id}`);
  });

  it("does NOT grant +200 credits to either user when an existing user logs in with a referralCode", async () => {
    const referrer = await mockPrisma.user.create({
      data: {
        name: "Referrer",
        email: "referrer@example.com",
        credits: 100,
        referralCode: "FRIEND88",
        referralCount: 2,
        isActive: true,
      },
    });

    const existing = await mockPrisma.user.create({
      data: {
        name: "Existing User",
        email: "existing@example.com",
        firebaseUid: "fb-existing",
        credits: 100,
        isActive: true,
      },
    });

    mockVerifyIdToken.mockResolvedValue({
      email: "existing@example.com",
      email_verified: true,
      uid: "fb-existing",
      name: "Existing User",
    });

    const res = await request(app)
      .post("/api/auth/google")
      .set(await csrfHeaders())
      .send({ idToken: "valid-token", referralCode: "FRIEND88" });

    expect(res.status).toBe(200);
    expect(res.body.credits).toBe(100);
    expect(res.body.referralBonusGranted).toBe(false);

    const reloadedExisting = await mockPrisma.user.findUnique({ where: { id: existing.id } });
    expect(reloadedExisting.credits).toBe(100);
    expect(reloadedExisting.referredById).toBeNull();

    const reloadedReferrer = await mockPrisma.user.findUnique({ where: { id: referrer.id } });
    expect(reloadedReferrer.referralCount).toBe(2);
    expect(reloadedReferrer.credits).toBe(100);

    const referrerTxns = await mockPrisma.creditTransaction.findMany({
      where: { userId: referrer.id },
    });
    expect(referrerTxns).toHaveLength(0);
  });

  it("safely ignores invalid, non-existent, inactive, and malformed referral codes without failing signup", async () => {
    await mockPrisma.user.create({
      data: {
        name: "Inactive Referrer",
        email: "inactive-ref@example.com",
        referralCode: "DEADCODE",
        isActive: false,
      },
    });

    const cases = [
      { email: "user1@example.com", uid: "uid-1", referralCode: "NOPE9999" },
      { email: "user2@example.com", uid: "uid-2", referralCode: "DEADCODE" },
      { email: "user3@example.com", uid: "uid-3", referralCode: { $ne: null } },
      { email: "user4@example.com", uid: "uid-4", referralCode: "bad code; DROP TABLE users;" },
    ];

    for (const testCase of cases) {
      mockVerifyIdToken.mockResolvedValueOnce({
        email: testCase.email,
        email_verified: true,
        uid: testCase.uid,
        name: "Test Candidate",
      });

      const res = await request(app)
        .post("/api/auth/google")
        .set(await csrfHeaders())
        .send({ idToken: "valid-token", referralCode: testCase.referralCode });

      expect(res.status).toBe(200);
      expect(res.body.credits).toBe(100);
      expect(res.body.referralBonusGranted).toBe(false);

      const user = await mockPrisma.user.findUnique({ where: { id: res.body.id } });
      expect(user.referredById).toBeNull();
    }
  });

  it("rejects self-referral if a referrer email matches the signing-up email", async () => {
    // Simulate a case where a referral code belongs to the same email (e.g. via normalized email check)
    const originalFindFirst = mockPrisma.user.findFirst;
    const findFirstSpy = jest.spyOn(mockPrisma.user, "findFirst");

    // First call in googleAuth checks existing user -> null; second call in tx looks up referrer -> same email
    findFirstSpy
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "11111111-1111-4111-8111-111111111111", email: "self@example.com" });

    mockVerifyIdToken.mockResolvedValue({
      email: "self@example.com",
      email_verified: true,
      uid: "fb-self",
      name: "Self User",
    });

    const res = await request(app)
      .post("/api/auth/google")
      .set(await csrfHeaders())
      .send({ idToken: "valid-token", referralCode: "SELFCODE" });

    findFirstSpy.mockImplementation(originalFindFirst);

    expect(res.status).toBe(200);
    expect(res.body.credits).toBe(100);
    expect(res.body.referralBonusGranted).toBe(false);

    const created = await mockPrisma.user.findUnique({ where: { id: res.body.id } });
    expect(created.referredById).toBeNull();
  });
});

describe("GET /api/user/referrals & universal referral chain", () => {
  it("automatically assigns a unique referralCode on signup and supports multi-hop referrals with privacy-safe history", async () => {
    // 1. Abhay signs up without any referral code -> gets his own referralCode automatically
    mockVerifyIdToken.mockResolvedValueOnce({
      email: "abhay@example.com",
      email_verified: true,
      uid: "fb-abhay",
      name: "Abhay Verma",
    });

    const abhaySignup = await request(app)
      .post("/api/auth/google")
      .set(await csrfHeaders())
      .send({ idToken: "token-abhay" });

    expect(abhaySignup.status).toBe(200);
    expect(abhaySignup.body.referralCode).toMatch(/^[A-Z0-9]{8}$/);
    expect(abhaySignup.body.credits).toBe(DEFAULT_INITIAL_CREDITS);

    // 2. Rahul signs up using Abhay's referral code (even lowercase) -> both get +200 credits
    mockVerifyIdToken.mockResolvedValueOnce({
      email: "rahul@example.com",
      email_verified: true,
      uid: "fb-rahul",
      name: "Rahul Sharma",
    });

    const rahulSignup = await request(app)
      .post("/api/auth/google")
      .set(await csrfHeaders())
      .send({
        idToken: "token-rahul",
        referralCode: abhaySignup.body.referralCode.toLowerCase(),
      });

    expect(rahulSignup.status).toBe(200);
    expect(rahulSignup.body.referralBonusGranted).toBe(true);
    expect(rahulSignup.body.credits).toBe(DEFAULT_INITIAL_CREDITS + REFERRAL_BONUS_CREDITS);
    expect(rahulSignup.body.referralCode).toMatch(/^[A-Z0-9]{8}$/);
    expect(rahulSignup.body.referralCode).not.toBe(abhaySignup.body.referralCode);

    // 3. Replaying Rahul's signup/login with the same referral code does NOT duplicate rewards
    mockVerifyIdToken.mockResolvedValueOnce({
      email: "rahul@example.com",
      email_verified: true,
      uid: "fb-rahul",
      name: "Rahul Sharma",
    });

    const rahulReplay = await request(app)
      .post("/api/auth/google")
      .set(await csrfHeaders())
      .send({
        idToken: "token-rahul",
        referralCode: abhaySignup.body.referralCode,
      });

    expect(rahulReplay.status).toBe(200);
    expect(rahulReplay.body.referralBonusGranted).toBe(false);
    expect(rahulReplay.body.credits).toBe(DEFAULT_INITIAL_CREDITS + REFERRAL_BONUS_CREDITS);

    // 4. Rahul refers Karan -> Rahul gets +200 (now 500), Karan gets +200 (300)
    mockVerifyIdToken.mockResolvedValueOnce({
      email: "karan@example.com",
      email_verified: true,
      uid: "fb-karan",
      name: "Karan Patel",
    });

    const karanSignup = await request(app)
      .post("/api/auth/google")
      .set(await csrfHeaders())
      .send({
        idToken: "token-karan",
        referralCode: rahulSignup.body.referralCode,
      });

    expect(karanSignup.status).toBe(200);
    expect(karanSignup.body.referralBonusGranted).toBe(true);
    expect(karanSignup.body.credits).toBe(DEFAULT_INITIAL_CREDITS + REFERRAL_BONUS_CREDITS);

    // 5. Verify Abhay's referral dashboard via GET /api/user/referrals
    const abhayDashboard = await request(app)
      .get("/api/user/referrals")
      .set("Cookie", [`token=${signAccessToken(abhaySignup.body.id)}`]);

    expect(abhayDashboard.status).toBe(200);
    // Single-use code was consumed when Rahul signed up
    expect(abhayDashboard.body.referralCode).toBeNull();
    expect(abhayDashboard.body.totalReferrals).toBe(1);
    expect(abhayDashboard.body.totalCreditsEarned).toBe(REFERRAL_BONUS_CREDITS);
    expect(abhayDashboard.body.credits).toBe(DEFAULT_INITIAL_CREDITS + REFERRAL_BONUS_CREDITS);
    expect(abhayDashboard.body.referrals).toHaveLength(1);
    expect(abhayDashboard.body.referrals[0]).toMatchObject({
      referredUserName: "Rahul S.",
      status: "completed",
      rewardEarned: REFERRAL_BONUS_CREDITS,
    });
    expect(JSON.stringify(abhayDashboard.body.referrals[0])).not.toContain("rahul@example.com");

    // 6. Verify Referral record and CreditTransaction.referralId linkage in DB
    const referralRows = await mockPrisma.referral.findMany({
      where: { referrerUserId: abhaySignup.body.id },
    });
    expect(referralRows).toHaveLength(1);
    const abhayBonusTxns = await mockPrisma.creditTransaction.findMany({
      where: { userId: abhaySignup.body.id, transactionType: "referral_bonus" },
    });
    expect(abhayBonusTxns).toHaveLength(1);
    expect(abhayBonusTxns[0].referralId).toBe(referralRows[0].id);
  });

  it("returns null referralCode on GET /api/user/referrals when missing and generates a 24h code on POST /api/user/referral-code", async () => {
    const legacy = await mockPrisma.user.create({
      data: { name: "Legacy User", email: "legacy@example.com", referralCode: null },
    });

    const dashRes = await request(app)
      .get("/api/user/referrals")
      .set("Cookie", [`token=${signAccessToken(legacy.id)}`]);

    expect(dashRes.status).toBe(200);
    expect(dashRes.body.referralCode).toBeNull();

    const genRes = await request(app)
      .post("/api/user/referral-code")
      .set(await csrfHeaders([`token=${signAccessToken(legacy.id)}`]));

    expect(genRes.status).toBe(200);
    expect(genRes.body.referralCode).toMatch(/^[A-Z0-9]{8}$/);
    expect(genRes.body.referralCodeExpiresAt).toBeTruthy();
  });

  it("expires a referral code immediately after single use and rejects reuse by another new user", async () => {
    mockVerifyIdToken.mockResolvedValueOnce({
      email: "owner@example.com",
      email_verified: true,
      uid: "fb-owner",
      name: "Owner User",
    });

    const ownerRes = await request(app)
      .post("/api/auth/google")
      .set(await csrfHeaders())
      .send({ idToken: "token-owner" });

    const singleUseCode = ownerRes.body.referralCode;
    expect(singleUseCode).toMatch(/^[A-Z0-9]{8}$/);
    expect(ownerRes.body.referralCodeExpiresAt).toBeTruthy();

    // First new user uses the code -> succeeds and consumes it
    mockVerifyIdToken.mockResolvedValueOnce({
      email: "first@example.com",
      email_verified: true,
      uid: "fb-first",
      name: "First User",
    });

    const firstRes = await request(app)
      .post("/api/auth/google")
      .set(await csrfHeaders())
      .send({ idToken: "token-first", referralCode: singleUseCode });

    expect(firstRes.status).toBe(200);
    expect(firstRes.body.referralBonusGranted).toBe(true);
    expect(firstRes.body.credits).toBe(DEFAULT_INITIAL_CREDITS + REFERRAL_BONUS_CREDITS);

    // Owner's referralCode is now cleared/expired in DB
    const ownerAfterUse = await mockPrisma.user.findUnique({ where: { id: ownerRes.body.id } });
    expect(ownerAfterUse.referralCode).toBeNull();
    expect(ownerAfterUse.referralCodeExpiresAt).toBeNull();
    expect(ownerAfterUse.credits).toBe(DEFAULT_INITIAL_CREDITS + REFERRAL_BONUS_CREDITS);

    // Second new user tries the same used code -> no bonus granted
    mockVerifyIdToken.mockResolvedValueOnce({
      email: "second@example.com",
      email_verified: true,
      uid: "fb-second",
      name: "Second User",
    });

    const secondRes = await request(app)
      .post("/api/auth/google")
      .set(await csrfHeaders())
      .send({ idToken: "token-second", referralCode: singleUseCode });

    expect(secondRes.status).toBe(200);
    expect(secondRes.body.referralBonusGranted).toBe(false);
    expect(secondRes.body.credits).toBe(DEFAULT_INITIAL_CREDITS);

    // Owner can generate a fresh 24-hour code via POST /api/user/referral-code
    const regenRes = await request(app)
      .post("/api/user/referral-code")
      .set(await csrfHeaders([`token=${signAccessToken(ownerRes.body.id)}`]));

    expect(regenRes.status).toBe(200);
    expect(regenRes.body.referralCode).toMatch(/^[A-Z0-9]{8}$/);
    expect(regenRes.body.referralCode).not.toBe(singleUseCode);
    expect(new Date(regenRes.body.referralCodeExpiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it("rejects referral codes older than 24 hours and clears expired codes on dashboard fetch", async () => {
    const expiredOwner = await mockPrisma.user.create({
      data: {
        name: "Expired Owner",
        email: "expired@example.com",
        referralCode: "OLD24HRS",
        referralCodeExpiresAt: new Date(Date.now() - 60 * 1000),
      },
    });

    mockVerifyIdToken.mockResolvedValueOnce({
      email: "late@example.com",
      email_verified: true,
      uid: "fb-late",
      name: "Late User",
    });

    const lateRes = await request(app)
      .post("/api/auth/google")
      .set(await csrfHeaders())
      .send({ idToken: "token-late", referralCode: "OLD24HRS" });

    expect(lateRes.status).toBe(200);
    expect(lateRes.body.referralBonusGranted).toBe(false);
    expect(lateRes.body.credits).toBe(DEFAULT_INITIAL_CREDITS);

    const dashRes = await request(app)
      .get("/api/user/referrals")
      .set("Cookie", [`token=${signAccessToken(expiredOwner.id)}`]);

    expect(dashRes.status).toBe(200);
    expect(dashRes.body.referralCode).toBeNull();
    expect(dashRes.body.referralCodeExpiresAt).toBeNull();
  });
});
