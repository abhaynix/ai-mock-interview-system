// End-to-end behaviour of the two resume endpoints against a fake Valkey:
//   POST /api/resume/analyze         -> resume:v1:<sha256>
//   POST /api/user/profile/resume    -> resume:v1:profile:<sha256>
// plus the HTTP contract when the AI layer is saturated (503 + Retry-After).
// The cache service itself is covered in resumeCache.test.js.
import request from "supertest";
import express from "express";
import cookieParser from "cookie-parser";
import csurf from "csurf";
import jwt from "jsonwebtoken";
import crypto from "crypto";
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

const mockAskAi = jest.fn();
jest.unstable_mockModule("../services/openRouter.service.js", () => ({
  askAi: mockAskAi,
  parseAiJson: (raw) => JSON.parse(raw),
  transcribeAudio: jest.fn(),
}));

const mockExtractPdfText = jest.fn();
jest.unstable_mockModule("../services/pdfText.js", () => ({
  extractPdfText: mockExtractPdfText,
}));

jest.unstable_mockModule("firebase-admin/app", () => ({
  initializeApp: jest.fn(),
  cert: jest.fn(),
  getApps: jest.fn(() => [{}]),
}));
jest.unstable_mockModule("firebase-admin/auth", () => ({
  getAuth: jest.fn(() => ({ verifyIdToken: jest.fn() })),
}));

// In-memory stand-in for Valkey. The real resumeCache service runs on top of it.
const store = new Map();
const fakeValkey = {
  isReady: true,
  get: jest.fn(async (key) => store.get(key) ?? null),
  set: jest.fn(async (key, value) => {
    store.set(key, value);
    return "OK";
  }),
};
let valkeyClient = fakeValkey;
jest.unstable_mockModule("../config/redis.js", () => ({
  getRedisClient: () => valkeyClient,
  createStoreOptions: () => ({}),
  closeRedis: jest.fn(),
}));

const userRouter = (await import("../routers/user.route.js")).default;
const interviewRouter = (await import("../routers/interview.route.js")).default;
const resumeRouter = (await import("../routers/resume.route.js")).default;
const { getCsrfCookieOptions } = await import("../middleware/csrf.js");

const app = express();
app.use(cookieParser());
app.use(csurf({ cookie: getCsrfCookieOptions() }));
app.use(express.json());
app.get("/api/csrf-token", (req, res) => res.status(200).json({ csrfToken: req.csrfToken() }));
app.use("/api/user", userRouter);
app.use("/api/interview", interviewRouter);
app.use("/api/resume", resumeRouter);
app.use((err, _req, res, next) => {
  if (err.code === "EBADCSRFTOKEN") return res.status(403).json({ message: "Invalid CSRF token." });
  return next(err);
});

const RESUME_TEXT = "Priya Nair - Senior Backend Engineer with 4 years of Node.js and PostgreSQL experience.";
const SHA = crypto.createHash("sha256").update(RESUME_TEXT).digest("hex");
const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n");

const ANALYZE_JSON = JSON.stringify({
  role: "Backend Engineer",
  experience: "4 years",
  projects: ["Payments Gateway"],
  skills: ["Node.js", "PostgreSQL"],
});
const PROFILE_JSON = JSON.stringify({
  targetRole: "Backend Engineer",
  experienceLevel: "4 years",
  skills: ["Node.js", "PostgreSQL"],
  projects: ["Payments Gateway"],
  education: "B.Tech in Computer Science",
  resumeSummary: "Backend engineer focused on APIs.",
});

let userId;

async function csrfHeaders(cookies = []) {
  const csrfRes = await request(app).get("/api/csrf-token").set("Cookie", cookies);
  const csrfCookies = (csrfRes.headers["set-cookie"] || []).map((c) => c.split(";")[0]);
  return { Cookie: [...cookies, ...csrfCookies], "x-csrf-token": csrfRes.body.csrfToken };
}

const authCookie = () => [`token=${jwt.sign({ userId, role: "user", type: "access" }, process.env.JWT_SECRET)}`];

const upload = async (url) =>
  request(app)
    .post(url)
    .set(await csrfHeaders(authCookie()))
    .attach("resume", PDF, { filename: "resume.pdf", contentType: "application/pdf" });

const analyze = () => upload("/api/resume/analyze");
const profile = () => upload("/api/user/profile/resume");

const saturated = () =>
  Object.assign(new Error("AI service is busy"), { status: 503, retryAfterSeconds: 5 });

beforeAll(() => {
  process.env.JWT_SECRET = "test-resume-cache-secret";
});

beforeEach(async () => {
  mockPrisma.__reset();
  jest.clearAllMocks();
  store.clear();
  valkeyClient = fakeValkey;
  const user = await mockPrisma.user.create({
    data: { name: "Priya", email: "priya@example.com", credits: 100, isActive: true },
  });
  userId = user.id;
  mockExtractPdfText.mockResolvedValue(RESUME_TEXT);
});

describe("resume analysis cache (POST /api/resume/analyze)", () => {
  it("misses once, stores the JSON for 24h under resume:v1:<sha256>, then serves the hit without calling the AI", async () => {
    mockAskAi.mockResolvedValue(ANALYZE_JSON);

    const first = await analyze();
    expect(first.status).toBe(200);
    expect(mockAskAi).toHaveBeenCalledTimes(1);
    expect(fakeValkey.set).toHaveBeenCalledWith(`resume:v1:${SHA}`, expect.any(String), { EX: 86400 });
    expect(JSON.parse(store.get(`resume:v1:${SHA}`))).toMatchObject({ role: "Backend Engineer" });

    const second = await analyze();
    expect(second.status).toBe(200);
    expect(mockAskAi).toHaveBeenCalledTimes(1); // cache hit
    expect(second.body).toMatchObject({
      role: "Backend Engineer",
      experience: "4 years",
      skills: ["Node.js", "PostgreSQL"],
    });
    // A hit still records the resume for the new upload
    expect(second.body.resumeId).not.toBe(first.body.resumeId);
  });

  it("calls the AI every time and writes nothing while Valkey is disconnected", async () => {
    valkeyClient = { ...fakeValkey, isReady: false };
    mockAskAi.mockResolvedValue(ANALYZE_JSON);

    expect((await analyze()).status).toBe(200);
    expect((await analyze()).status).toBe(200);
    expect(mockAskAi).toHaveBeenCalledTimes(2);
    expect(fakeValkey.get).not.toHaveBeenCalled();
    expect(fakeValkey.set).not.toHaveBeenCalled();
  });

  it("falls back to the AI when a Valkey read or write throws", async () => {
    mockAskAi.mockResolvedValue(ANALYZE_JSON);
    valkeyClient = {
      isReady: true,
      get: jest.fn(async () => {
        throw new Error("connection reset");
      }),
      set: jest.fn(async () => {
        throw new Error("connection reset");
      }),
    };

    const res = await analyze();
    expect(res.status).toBe(200);
    expect(res.body.role).toBe("Backend Engineer");
    expect(mockAskAi).toHaveBeenCalledTimes(1);
  });

  it("does not cache an invalid AI answer", async () => {
    mockAskAi.mockResolvedValue("[]");

    const res = await analyze();
    expect(res.status).toBe(502);
    expect(fakeValkey.set).not.toHaveBeenCalled();
  });
});

describe("profile resume cache (POST /api/user/profile/resume)", () => {
  it("misses once, stores under resume:v1:profile:<sha256> for 24h, then serves the hit without the AI", async () => {
    mockAskAi.mockResolvedValue(PROFILE_JSON);

    const first = await profile();
    expect(first.status).toBe(200);
    expect(mockAskAi).toHaveBeenCalledTimes(1);
    expect(fakeValkey.set).toHaveBeenCalledWith(`resume:v1:profile:${SHA}`, expect.any(String), { EX: 86400 });

    const second = await profile();
    expect(second.status).toBe(200);
    expect(mockAskAi).toHaveBeenCalledTimes(1); // cache hit
    expect(second.body.profile).toMatchObject({
      targetRole: "Backend Engineer",
      education: "B.Tech in Computer Science",
    });
  });

  it("falls back to the AI and still saves the profile while Valkey is disconnected", async () => {
    valkeyClient = { ...fakeValkey, isReady: false };
    mockAskAi.mockResolvedValue(PROFILE_JSON);

    const res = await profile();
    expect(res.status).toBe(200);
    expect(res.body.profile.targetRole).toBe("Backend Engineer");
    expect(fakeValkey.set).not.toHaveBeenCalled();
  });
});

describe("the two endpoints never share a cache entry for the same resume text", () => {
  it("analysis and profile extractions use different keys and schemas", async () => {
    mockAskAi.mockResolvedValueOnce(ANALYZE_JSON).mockResolvedValueOnce(PROFILE_JSON);

    expect((await analyze()).status).toBe(200);
    const profileRes = await profile();

    expect(profileRes.status).toBe(200);
    expect(mockAskAi).toHaveBeenCalledTimes(2); // profile was a miss despite the cached analysis
    expect([...store.keys()].sort()).toEqual([`resume:v1:${SHA}`, `resume:v1:profile:${SHA}`].sort());
    expect(profileRes.body.profile.education).toBe("B.Tech in Computer Science");
  });
});
describe("saturated AI layer reaches the client as 503 + Retry-After", () => {
  it("POST /api/resume/analyze", async () => {
    mockAskAi.mockRejectedValue(saturated());

    const res = await analyze();
    expect(res.status).toBe(503);
    expect(res.headers["retry-after"]).toBe("5");
    expect(fakeValkey.set).not.toHaveBeenCalled();
  });

  it("POST /api/user/profile/resume", async () => {
    mockAskAi.mockRejectedValue(saturated());

    const res = await profile();
    expect(res.status).toBe(503);
    expect(res.headers["retry-after"]).toBe("5");
  });

  it("serves a cache hit even while the AI layer is saturated", async () => {
    mockAskAi.mockResolvedValueOnce(ANALYZE_JSON);
    expect((await analyze()).status).toBe(200);

    mockAskAi.mockRejectedValue(saturated());
    const res = await analyze();
    expect(res.status).toBe(200);
    expect(res.headers["retry-after"]).toBeUndefined();
  });
});
