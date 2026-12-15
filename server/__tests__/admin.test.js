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

const { createApp } = await import("../app.js");
const { recordActivity, resetPresenceStore } = await import(
  "../services/presence.service.js"
);

const app = createApp();

function signAccessToken(userId, role = "user") {
  return jwt.sign({ userId, role, type: "access" }, process.env.JWT_SECRET);
}

async function csrfHeaders(cookies = []) {
  const csrfRes = await request(app).get("/api/csrf-token").set("Cookie", cookies);
  const csrfCookies = (csrfRes.headers["set-cookie"] || []).map((c) => c.split(";")[0]);
  return {
    Cookie: [...cookies, ...csrfCookies],
    "x-csrf-token": csrfRes.body.csrfToken,
  };
}

function extractCookies(res) {
  const raw = res.headers["set-cookie"] || [];
  const map = {};
  for (const header of raw) {
    const [pair] = header.split(";");
    const idx = pair.indexOf("=");
    if (idx > 0) map[pair.slice(0, idx)] = pair.slice(idx + 1);
  }
  return map;
}

const originalAdminEmails = process.env.ADMIN_EMAILS;

beforeAll(() => {
  process.env.JWT_SECRET = "test-admin-secret-key-123456";
});

beforeEach(() => {
  mockPrisma.__reset();
  resetPresenceStore();
  jest.clearAllMocks();
  process.env.ADMIN_EMAILS = "abhayyy.dev@gmail.com";
});

afterAll(() => {
  if (originalAdminEmails === undefined) {
    delete process.env.ADMIN_EMAILS;
  } else {
    process.env.ADMIN_EMAILS = originalAdminEmails;
  }
});

describe("Admin Panel Backend", () => {
  describe("Auto-Admin on Verified Google Auth", () => {
    it("grants role='admin' to abhayyy.dev@gmail.com on verified Google signup and keeps others as 'user'", async () => {
      mockVerifyIdToken.mockResolvedValueOnce({
        email: "  Abhayyy.Dev@gmail.com ",
        email_verified: true,
        uid: "firebase-admin-uid",
        name: "Abhay",
        picture: "https://example.com/abhay.png",
      });

      const adminRes = await request(app)
        .post("/api/auth/google")
        .set(await csrfHeaders())
        .send({ idToken: "valid-admin-token" });

      expect(adminRes.status).toBe(200);
      expect(adminRes.body.role).toBe("admin");
      const adminCookies = extractCookies(adminRes);
      const decodedAdmin = jwt.verify(adminCookies.token, process.env.JWT_SECRET);
      expect(decodedAdmin.role).toBe("admin");

      mockVerifyIdToken.mockResolvedValueOnce({
        email: "candidate@example.com",
        email_verified: true,
        uid: "firebase-user-uid",
        name: "Regular Candidate",
      });

      const userRes = await request(app)
        .post("/api/auth/google")
        .set(await csrfHeaders())
        .send({ idToken: "valid-user-token" });

      expect(userRes.status).toBe(200);
      expect(userRes.body.role).toBe("user");
      const userCookies = extractCookies(userRes);
      const decodedUser = jwt.verify(userCookies.token, process.env.JWT_SECRET);
      expect(decodedUser.role).toBe("user");
    });

    it("promotes an existing allowlisted user from 'user' to 'admin' on verified Google login", async () => {
      const existing = await mockPrisma.user.create({
        data: {
          name: "Abhay",
          email: "abhayyy.dev@gmail.com",
          role: "user",
        },
      });

      mockVerifyIdToken.mockResolvedValueOnce({
        email: "abhayyy.dev@gmail.com",
        email_verified: true,
        uid: "firebase-admin-uid-2",
        name: "Abhay",
      });

      const res = await request(app)
        .post("/api/auth/google")
        .set(await csrfHeaders())
        .send({ idToken: "valid-login-token" });

      expect(res.status).toBe(200);
      expect(res.body.role).toBe("admin");
      const reloaded = await mockPrisma.user.findUnique({ where: { id: existing.id } });
      expect(reloaded.role).toBe("admin");
    });
  });

  describe("isAdmin Middleware & Access Control", () => {
    it("returns 403 for non-admin users on /api/admin/* even if JWT claims role='admin'", async () => {
      const regularUser = await mockPrisma.user.create({
        data: { name: "Normal User", email: "normal@example.com", role: "user" },
      });

      const staleAdminCookie = `token=${signAccessToken(regularUser.id, "admin")}`;

      const overviewRes = await request(app)
        .get("/api/admin/overview")
        .set("Cookie", [staleAdminCookie]);
      expect(overviewRes.status).toBe(403);

      const usersRes = await request(app)
        .get("/api/admin/users")
        .set("Cookie", [staleAdminCookie]);
      expect(usersRes.status).toBe(403);

      const creditRes = await request(app)
        .post(`/api/admin/users/${regularUser.id}/credits`)
        .set(await csrfHeaders([staleAdminCookie]))
        .send({ delta: 500, reason: "Unauthorized attempt" });
      expect(creditRes.status).toBe(403);

      const auditRes = await request(app)
        .get("/api/admin/audit-logs")
        .set("Cookie", [staleAdminCookie]);
      expect(auditRes.status).toBe(403);
    });

    it("returns 403 when an admin account is deactivated in the database", async () => {
      const inactiveAdmin = await mockPrisma.user.create({
        data: {
          name: "Inactive Admin",
          email: "inactive-admin@example.com",
          role: "admin",
          isActive: false,
        },
      });

      const res = await request(app)
        .get("/api/admin/overview")
        .set("Cookie", [`token=${signAccessToken(inactiveAdmin.id, "admin")}`]);
      expect(res.status).toBe(403);
    });
  });

  describe("Self-Lockout Guard & User Profile Editing", () => {
    it("prevents an admin from deactivating or demoting themselves (400)", async () => {
      const admin = await mockPrisma.user.create({
        data: { name: "Admin", email: "abhayyy.dev@gmail.com", role: "admin" },
      });
      const cookie = `token=${signAccessToken(admin.id, "admin")}`;

      const deactivateRes = await request(app)
        .patch(`/api/admin/users/${admin.id}`)
        .set(await csrfHeaders([cookie]))
        .send({ isActive: false });
      expect(deactivateRes.status).toBe(400);

      const demoteRes = await request(app)
        .patch(`/api/admin/users/${admin.id}`)
        .set(await csrfHeaders([cookie]))
        .send({ role: "user" });
      expect(demoteRes.status).toBe(400);

      const reloaded = await mockPrisma.user.findUnique({ where: { id: admin.id } });
      expect(reloaded.isActive).toBe(true);
      expect(reloaded.role).toBe("admin");
    });

    it("allows admin to edit another user's account and saved profile and records an audit log", async () => {
      const admin = await mockPrisma.user.create({
        data: { name: "Admin", email: "abhayyy.dev@gmail.com", role: "admin" },
      });
      const target = await mockPrisma.user.create({
        data: { name: "Old Name", email: "target@example.com", role: "user", credits: 100 },
      });
      const cookie = `token=${signAccessToken(admin.id, "admin")}`;

      const res = await request(app)
        .patch(`/api/admin/users/${target.id}`)
        .set(await csrfHeaders([cookie]))
        .send({
          name: "Updated Candidate",
          isActive: true,
          profile: {
            targetRole: "Staff Engineer",
            experienceLevel: "5 years",
            skills: ["Node.js", "PostgreSQL"],
            projects: ["Distributed Queue"],
            education: "B.Tech CS",
            resumeSummary: "Experienced backend systems engineer.",
          },
        });

      expect(res.status).toBe(200);
      expect(res.body.user.name).toBe("Updated Candidate");
      expect(res.body.user.profile.targetRole).toBe("Staff Engineer");
      expect(res.body.user.profileCompleteness).toBe(100);

      const logs = await mockPrisma.adminAuditLog.findMany();
      expect(logs).toHaveLength(1);
      expect(logs[0].action).toBe("user_updated");
      expect(logs[0].adminId).toBe(admin.id);
      expect(logs[0].targetUserId).toBe(target.id);
    });
  });

  describe("Atomic Credit Adjustments & Audit Logs", () => {
    it("atomically updates credits, blocks negative balance overdrafts, and logs AdminAuditLog + CreditTransaction", async () => {
      const admin = await mockPrisma.user.create({
        data: { name: "Abhay Admin", email: "abhayyy.dev@gmail.com", role: "admin" },
      });
      const target = await mockPrisma.user.create({
        data: { name: "Priya", email: "priya@example.com", role: "user", credits: 100 },
      });
      const cookie = `token=${signAccessToken(admin.id, "admin")}`;

      const grantRes = await request(app)
        .post(`/api/admin/users/${target.id}/credits`)
        .set(await csrfHeaders([cookie]))
        .send({ delta: 200, type: "referral_bonus", reason: "Referral bonus for campus drive" });

      expect(grantRes.status).toBe(200);
      expect(grantRes.body.user.credits).toBe(300);
      expect(grantRes.body.auditLog.action).toBe("referral_bonus_granted");
      expect(grantRes.body.auditLog.delta).toBe(200);

      const deductRes = await request(app)
        .post(`/api/admin/users/${target.id}/credits`)
        .set(await csrfHeaders([cookie]))
        .send({ delta: -50, reason: "Manual correction" });

      expect(deductRes.status).toBe(200);
      expect(deductRes.body.user.credits).toBe(250);

      const overdraftRes = await request(app)
        .post(`/api/admin/users/${target.id}/credits`)
        .set(await csrfHeaders([cookie]))
        .send({ delta: -500, reason: "Too large deduction" });

      expect(overdraftRes.status).toBe(400);
      const reloaded = await mockPrisma.user.findUnique({ where: { id: target.id } });
      expect(reloaded.credits).toBe(250);

      const missingReasonRes = await request(app)
        .post(`/api/admin/users/${target.id}/credits`)
        .set(await csrfHeaders([cookie]))
        .send({ delta: 25, reason: "   " });
      expect(missingReasonRes.status).toBe(400);

      const logsRes = await request(app)
        .get("/api/admin/audit-logs")
        .set("Cookie", [cookie]);

      expect(logsRes.status).toBe(200);
      expect(logsRes.body.logs).toHaveLength(2);
      expect(logsRes.body.logs[0].admin.email).toBe("abhayyy.dev@gmail.com");
      expect(logsRes.body.logs[0].targetUser.email).toBe("priya@example.com");

      const txns = await mockPrisma.creditTransaction.findMany({ where: { userId: target.id } });
      expect(txns).toHaveLength(2);
    });
  });

  describe("Live Presence & Overview Analytics (Today / 24h / 7d / 30d)", () => {
    it("tracks POST /api/user/activity and returns accurate window counts, funnel stats, and presence breakdown", async () => {
      const admin = await mockPrisma.user.create({
        data: { name: "Admin", email: "abhayyy.dev@gmail.com", role: "admin" },
      });
      const userA = await mockPrisma.user.create({
        data: { name: "Alice", email: "alice@example.com", role: "user", referralCode: "ALICE1" },
      });
      const userB = await mockPrisma.user.create({
        data: { name: "Bob", email: "bob@example.com", role: "user", referralCode: "BOB22" },
      });
      const userC = await mockPrisma.user.create({
        data: { name: "Charlie", email: "charlie@example.com", role: "user", isActive: false },
      });

      const badHeartbeat = await request(app)
        .post("/api/user/activity")
        .set(await csrfHeaders([`token=${signAccessToken(userA.id)}`]))
        .send({ state: "flying_spaceship", path: "/interview" });
      expect(badHeartbeat.status).toBe(400);

      const okHeartbeat = await request(app)
        .post("/api/user/activity")
        .set(await csrfHeaders([`token=${signAccessToken(userA.id)}`]))
        .send({ state: "in_interview", path: "/interview" });
      expect(okHeartbeat.status).toBe(200);
      expect(okHeartbeat.body.state).toBe("in_interview");

      await recordActivity(userB.id, {
        state: "editing_profile",
        path: "/profile",
        now: Date.now() - 90 * 1000,
      });

      const now = Date.now();
      const HOUR = 60 * 60 * 1000;
      const DAY = 24 * HOUR;
      const todayUtcMidnight = Date.UTC(
        new Date(now).getUTCFullYear(),
        new Date(now).getUTCMonth(),
        new Date(now).getUTCDate(),
      );
      const todaySample = new Date(Math.min(now - 1000, todayUtcMidnight + 1000));

      await mockPrisma.interview.create({
        data: {
          userId: userA.id,
          role: "Backend Engineer",
          experienceLevel: "3 years",
          interviewType: "Technical",
          status: "complete",
          createdAt: todaySample,
        },
      });
      await mockPrisma.interview.create({
        data: {
          userId: userB.id,
          role: "Frontend Engineer",
          experienceLevel: "2 years",
          interviewType: "Technical",
          status: "Incomplete",
          createdAt: new Date(now - 4 * DAY),
        },
      });
      await mockPrisma.interview.create({
        data: {
          userId: userA.id,
          role: "System Design",
          experienceLevel: "3 years",
          interviewType: "SystemDesign",
          status: "complete",
          createdAt: new Date(now - 15 * DAY),
        },
      });
      await mockPrisma.interview.create({
        data: {
          userId: userC.id,
          role: "HR",
          experienceLevel: "1 year",
          interviewType: "HR",
          status: "Incomplete",
          createdAt: new Date(now - 45 * DAY),
        },
      });

      const adminCookie = `token=${signAccessToken(admin.id, "admin")}`;
      const overviewRes = await request(app)
        .get("/api/admin/overview")
        .set("Cookie", [adminCookie]);

      expect(overviewRes.status).toBe(200);
      const body = overviewRes.body;

      expect(body.livePresence.activeNow).toBe(1);
      expect(body.livePresence.counts.in_interview).toBe(1);
      expect(body.livePresence.counts.idle).toBe(1);
      expect(body.livePresence.users).toHaveLength(2);

      expect(body.interviews.today.started).toBe(1);
      expect(body.interviews.today.completed).toBe(1);
      expect(body.interviews.last24h.started).toBe(1);
      expect(body.interviews.last7d.started).toBe(2);
      expect(body.interviews.last7d.completed).toBe(1);
      expect(body.interviews.last7d.daily).toHaveLength(7);
      expect(body.interviews.last30d.started).toBe(3);
      expect(body.interviews.last30d.completed).toBe(2);
      expect(body.interviews.last30d.daily).toHaveLength(30);

      expect(body.funnel.totalUsers).toBe(4);
      expect(body.funnel.usersStartedInterview).toBe(3);
      expect(body.funnel.usersCompletedInterview).toBe(1);
      expect(body.funnel.completionRate).toBe(33.3);

      const onlineUsersRes = await request(app)
        .get("/api/admin/users?status=online")
        .set("Cookie", [adminCookie]);
      expect(onlineUsersRes.status).toBe(200);
      expect(onlineUsersRes.body.users).toHaveLength(1);
      expect(onlineUsersRes.body.users[0].email).toBe("alice@example.com");
      expect(onlineUsersRes.body.users[0].currentActivity.state).toBe("in_interview");

      const searchRefRes = await request(app)
        .get("/api/admin/users?search=BOB22")
        .set("Cookie", [adminCookie]);
      expect(searchRefRes.status).toBe(200);
      expect(searchRefRes.body.users).toHaveLength(1);
      expect(searchRefRes.body.users[0].email).toBe("bob@example.com");

      const deactivatedRes = await request(app)
        .get("/api/admin/users?status=deactivated")
        .set("Cookie", [adminCookie]);
      expect(deactivatedRes.status).toBe(200);
      expect(deactivatedRes.body.users).toHaveLength(1);
      expect(deactivatedRes.body.users[0].email).toBe("charlie@example.com");
    });
  });
});
