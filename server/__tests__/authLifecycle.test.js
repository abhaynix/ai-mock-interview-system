import request from "supertest";
import jwt from "jsonwebtoken";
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

const { createApp } = await import("../app.js");
const { authLimiter, readLimiter } = await import("../middleware/rateLimiter.js");
const { genAccessToken } = await import("../config/token.js");

const ORIG_ENV = {
  JWT_SECRET: process.env.JWT_SECRET,
  JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET,
  JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
  TRUST_PROXY_HOPS: process.env.TRUST_PROXY_HOPS,
  FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID,
  FIREBASE_CLIENT_EMAIL: process.env.FIREBASE_CLIENT_EMAIL,
  FIREBASE_PRIVATE_KEY: process.env.FIREBASE_PRIVATE_KEY,
  RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID,
  RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET,
  RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET,
};

function parseSetCookies(res) {
  const out = {};
  for (const header of res.headers["set-cookie"] || []) {
    const [pair] = header.split(";");
    const idx = pair.indexOf("=");
    if (idx > 0) {
      out[pair.slice(0, idx)] = pair.slice(idx + 1);
    }
  }
  return out;
}

function cookieHeaderFrom(map) {
  return Object.entries(map)
    .filter(([, v]) => Boolean(v))
    .map(([k, v]) => `${k}=${v}`);
}

async function getCsrf(app, ip = "198.51.100.1", cookies = []) {
  const res = await request(app)
    .get("/api/csrf-token")
    .set("X-Forwarded-For", ip)
    .set("Cookie", cookies);
  const nextCookies = { ...Object.fromEntries(cookies.map((c) => c.split("="))), ...parseSetCookies(res) };
  return {
    cookies: cookieHeaderFrom(nextCookies),
    token: res.body.csrfToken,
  };
}

describe("Auth lifecycle, proxy hops, security & graceful unconfigured payments", () => {
  beforeAll(() => {
    process.env.JWT_SECRET = "test-auth-lifecycle-secret";
    delete process.env.JWT_ACCESS_SECRET;
    delete process.env.JWT_REFRESH_SECRET;
    process.env.FIREBASE_PROJECT_ID = "test-project";
    process.env.FIREBASE_CLIENT_EMAIL = "test@test.iam.gserviceaccount.com";
    process.env.FIREBASE_PRIVATE_KEY =
      "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQDTEST\n-----END PRIVATE KEY-----";
  });

  beforeEach(() => {
    mockPrisma.__reset();
    mockVerifyIdToken.mockReset();
    mockCheckDatabaseHealth.mockResolvedValue({ ok: true });
    process.env.TRUST_PROXY_HOPS = "1";
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
  });

  afterAll(() => {
    for (const [key, val] of Object.entries(ORIG_ENV)) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
  });

  it("completes full signup -> session -> refresh rotation -> replay revocation -> logout lifecycle", async () => {
    const app = createApp();
    const ip = "203.0.113.10";
    authLimiter.resetKey?.(ip);
    readLimiter.resetKey?.(ip);

    mockVerifyIdToken.mockResolvedValue({
      uid: "firebase-lifecycle-1",
      email: "lifecycle@example.com",
      email_verified: true,
      name: "Lifecycle User",
    });

    // 1. Signup via POST /api/auth/google with CSRF
    const csrf1 = await getCsrf(app, ip);
    const loginRes = await request(app)
      .post("/api/auth/google")
      .set("X-Forwarded-For", ip)
      .set("Cookie", csrf1.cookies)
      .set("x-csrf-token", csrf1.token)
      .send({ idToken: "valid-firebase-token" });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.email).toBe("lifecycle@example.com");
    expect(loginRes.body.credits).toBe(100);

    const authCookies = parseSetCookies(loginRes);
    expect(authCookies.token).toBeTruthy();
    expect(authCookies.refreshToken).toBeTruthy();

    // 2. Session check while signed in
    const sessionRes = await request(app)
      .get("/api/auth/session")
      .set("X-Forwarded-For", ip)
      .set("Cookie", [`token=${authCookies.token}`]);

    expect(sessionRes.status).toBe(200);
    expect(sessionRes.body.authenticated).toBe(true);
    expect(sessionRes.body.canRefresh).toBe(false);
    expect(sessionRes.body.user.email).toBe("lifecycle@example.com");

    // 3. Invalid / expired access token rejected by protected endpoint
    const expiredAccess = jwt.sign(
      { userId: loginRes.body.id, role: "user", type: "access" },
      process.env.JWT_SECRET,
      { expiresIn: -10 },
    );
    const expiredRes = await request(app)
      .get("/api/user/current-user")
      .set("X-Forwarded-For", ip)
      .set("Cookie", [`token=${expiredAccess}`]);
    expect(expiredRes.status).toBe(401);

    // Expired access + valid refresh cookie reports canRefresh: true
    const canRefreshSession = await request(app)
      .get("/api/auth/session")
      .set("X-Forwarded-For", ip)
      .set("Cookie", [`token=${expiredAccess}`, `refreshToken=${authCookies.refreshToken}`]);
    expect(canRefreshSession.status).toBe(200);
    expect(canRefreshSession.body.authenticated).toBe(false);
    expect(canRefreshSession.body.canRefresh).toBe(true);

    // 4. Refresh rotates tokens and issues fresh access + refresh cookies
    const csrf2 = await getCsrf(app, ip, [`refreshToken=${authCookies.refreshToken}`]);
    const refreshRes = await request(app)
      .post("/api/auth/refresh")
      .set("X-Forwarded-For", ip)
      .set("Cookie", csrf2.cookies)
      .set("x-csrf-token", csrf2.token);

    expect(refreshRes.status).toBe(200);
    const rotatedCookies = parseSetCookies(refreshRes);
    expect(rotatedCookies.token).toBeTruthy();
    expect(rotatedCookies.refreshToken).toBeTruthy();
    expect(rotatedCookies.refreshToken).not.toBe(authCookies.refreshToken);

    // 5. Replaying the old (already rotated) refresh token revokes ALL active tokens for that user
    const csrf3 = await getCsrf(app, ip, [`refreshToken=${authCookies.refreshToken}`]);
    const replayRes = await request(app)
      .post("/api/auth/refresh")
      .set("X-Forwarded-For", ip)
      .set("Cookie", csrf3.cookies)
      .set("x-csrf-token", csrf3.token);
    expect(replayRes.status).toBe(401);

    // Even the previously rotated token is now revoked by reuse detection
    const csrf4 = await getCsrf(app, ip, [`refreshToken=${rotatedCookies.refreshToken}`]);
    const afterReuseRes = await request(app)
      .post("/api/auth/refresh")
      .set("X-Forwarded-For", ip)
      .set("Cookie", csrf4.cookies)
      .set("x-csrf-token", csrf4.token);
    expect(afterReuseRes.status).toBe(401);

    // 6. Re-login and logout clears cookies and revokes refresh token
    const csrf5 = await getCsrf(app, ip);
    const relogin = await request(app)
      .post("/api/auth/google")
      .set("X-Forwarded-For", ip)
      .set("Cookie", csrf5.cookies)
      .set("x-csrf-token", csrf5.token)
      .send({ idToken: "valid-firebase-token" });
    expect(relogin.status).toBe(200);
    const reloginCookies = parseSetCookies(relogin);

    const csrf6 = await getCsrf(app, ip, [
      `token=${reloginCookies.token}`,
      `refreshToken=${reloginCookies.refreshToken}`,
    ]);
    const logoutRes = await request(app)
      .post("/api/auth/logout")
      .set("X-Forwarded-For", ip)
      .set("Cookie", csrf6.cookies)
      .set("x-csrf-token", csrf6.token);

    expect(logoutRes.status).toBe(200);
    expect(logoutRes.body.message).toBe("Logged out successfully.");
  });

  it("parses client IP accurately under TRUST_PROXY_HOPS=1 vs TRUST_PROXY_HOPS=2", async () => {
    // 1 hop (User -> Caddy -> Express): rightmost X-Forwarded-For entry is the real client IP.
    // Spoofed left entries must not bypass authLimiter.
    process.env.TRUST_PROXY_HOPS = "1";
    const appOneHop = createApp();
    const realClient1 = "203.0.113.71";
    authLimiter.resetKey?.(realClient1);

    mockVerifyIdToken.mockRejectedValue({ code: "auth/argument-error" });

    for (let i = 0; i < 20; i++) {
      const spoofedLeft = `10.0.0.${i + 1}`;
      const csrf = await getCsrf(appOneHop, `${spoofedLeft}, ${realClient1}`);
      const res = await request(appOneHop)
        .post("/api/auth/google")
        .set("X-Forwarded-For", `${spoofedLeft}, ${realClient1}`)
        .set("Cookie", csrf.cookies)
        .set("x-csrf-token", csrf.token)
        .send({ idToken: "bad-token" });
      expect(res.status).toBe(401);
    }

    const csrfBlocked = await getCsrf(appOneHop, `10.0.9.9, ${realClient1}`);
    const blockedOneHop = await request(appOneHop)
      .post("/api/auth/google")
      .set("X-Forwarded-For", `10.0.9.9, ${realClient1}`)
      .set("Cookie", csrfBlocked.cookies)
      .set("x-csrf-token", csrfBlocked.token)
      .send({ idToken: "bad-token" });
    expect(blockedOneHop.status).toBe(429);

    // 2 hops (User -> Cloudflare -> Caddy -> Express):
    // X-Forwarded-For has "realClient, cloudflareHop", so Express trust proxy 2 extracts realClient.
    process.env.TRUST_PROXY_HOPS = "2";
    const appTwoHops = createApp();
    const cfEdge = "172.64.0.10";
    const clientA = "198.51.100.81";
    const clientB = "198.51.100.82";
    authLimiter.resetKey?.(clientA);
    authLimiter.resetKey?.(clientB);
    authLimiter.resetKey?.(cfEdge);

    for (let i = 0; i < 20; i++) {
      const csrf = await getCsrf(appTwoHops, `${clientA}, ${cfEdge}`);
      const res = await request(appTwoHops)
        .post("/api/auth/google")
        .set("X-Forwarded-For", `${clientA}, ${cfEdge}`)
        .set("Cookie", csrf.cookies)
        .set("x-csrf-token", csrf.token)
        .send({ idToken: "bad-token" });
      expect(res.status).toBe(401);
    }

    // clientA is blocked, while clientB behind the same Cloudflare edge IP is NOT blocked
    const csrfB = await getCsrf(appTwoHops, `${clientB}, ${cfEdge}`);
    const okClientB = await request(appTwoHops)
      .post("/api/auth/google")
      .set("X-Forwarded-For", `${clientB}, ${cfEdge}`)
      .set("Cookie", csrfB.cookies)
      .set("x-csrf-token", csrfB.token)
      .send({ idToken: "bad-token" });
    expect(okClientB.status).toBe(401);
  });

  it("does not count successful logins against authLimiter (skipSuccessfulRequests)", async () => {
    const app = createApp();
    const ip = "203.0.113.99";
    authLimiter.resetKey?.(ip);

    mockVerifyIdToken.mockResolvedValue({
      uid: "uid-success-burst",
      email: "success.burst@example.com",
      email_verified: true,
      name: "Burst User",
    });

    for (let i = 0; i < 25; i++) {
      const csrf = await getCsrf(app, ip);
      const res = await request(app)
        .post("/api/auth/google")
        .set("X-Forwarded-For", ip)
        .set("Cookie", csrf.cookies)
        .set("x-csrf-token", csrf.token)
        .send({ idToken: "valid-token" });
      expect(res.status).toBe(200);
    }
  });

  it("returns graceful unconfigured payment pack response and safe security/error responses", async () => {
    const app = createApp();
    const ip = "203.0.113.105";
    readLimiter.resetKey?.(ip);

    // Unconfigured Razorpay packs -> 200 configured: false
    const packsRes = await request(app).get("/api/payment/packs").set("X-Forwarded-For", ip);
    expect(packsRes.status).toBe(200);
    expect(packsRes.body).toEqual({
      message: "Payments are currently unavailable.",
      configured: false,
      keyId: null,
      packs: [],
    });

    // Unconfigured Razorpay order -> 503 without leaking secrets
    const user = await mockPrisma.user.create({
      data: { name: "Buyer", email: "buyer@example.com", credits: 100 },
    });
    const accessToken = genAccessToken(user.id, "user");
    const csrf = await getCsrf(app, ip, [`token=${accessToken}`]);
    const orderRes = await request(app)
      .post("/api/payment/create-order")
      .set("X-Forwarded-For", ip)
      .set("Cookie", csrf.cookies)
      .set("x-csrf-token", csrf.token)
      .send({ packId: "starter" });
    expect(orderRes.status).toBe(503);
    expect(orderRes.body.message).toBe("Payments are not configured.");

    // Missing CSRF -> 403
    const noCsrf = await request(app)
      .post("/api/payment/create-order")
      .set("X-Forwarded-For", ip)
      .set("Cookie", [`token=${accessToken}`])
      .send({ packId: "starter" });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body).toEqual({ message: "Invalid CSRF token." });

    // Unknown API route -> JSON 404
    const notFound = await request(app).get("/api/nonexistent-endpoint").set("X-Forwarded-For", ip);
    expect(notFound.status).toBe(404);
    expect(notFound.body).toEqual({ message: "Route not found." });

    // Safe 500 error response never leaks stack trace or secrets
    jest.spyOn(mockPrisma.user, "findUnique").mockRejectedValueOnce(
      new Error("postgres://secret-user:supersecret@db.example.com/prod"),
    );
    const errRes = await request(app)
      .get("/api/user/current-user")
      .set("X-Forwarded-For", ip)
      .set("Cookie", [`token=${accessToken}`]);
    expect(errRes.status).toBe(500);
    expect(JSON.stringify(errRes.body)).not.toContain("supersecret");
    expect(JSON.stringify(errRes.body)).not.toContain("stack");
  });
});
