import request from "supertest";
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

const mockAskAi = jest.fn();
jest.unstable_mockModule("../services/openRouter.service.js", () => ({
  askAi: mockAskAi,
  parseAiJson: (raw) => JSON.parse(raw),
  transcribeAudio: jest.fn(),
}));

const mockGetCachedResume = jest.fn(async () => null);
const mockSetCachedResume = jest.fn(async () => {});
jest.unstable_mockModule("../services/resumeCache.js", () => ({
  getCachedResumeExtraction: mockGetCachedResume,
  cacheResumeExtraction: mockSetCachedResume,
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
  getAuth: jest.fn(() => ({
    verifyIdToken: jest.fn(),
  })),
}));

const userRouter = (await import("../routers/user.route.js")).default;
const interviewRouter = (await import("../routers/interview.route.js")).default;
const { getCsrfCookieOptions } = await import("../middleware/csrf.js");

const app = express();
app.use(cookieParser());
app.use(csurf({ cookie: getCsrfCookieOptions() }));
app.use(express.json());
app.get("/api/csrf-token", (req, res) => {
  res.status(200).json({ csrfToken: req.csrfToken() });
});
app.use("/api/user", userRouter);
app.use("/api/interview", interviewRouter);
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
  process.env.JWT_SECRET = "test-profile-secret-123";
});

beforeEach(() => {
  mockPrisma.__reset();
  jest.clearAllMocks();
});

describe("Saved User Profile APIs", () => {
  it("POST /api/user/profile/resume caches the extraction under the profile scope and reuses it without the AI", async () => {
    const user = await mockPrisma.user.create({
      data: { name: "Priya", email: "priya-cache@example.com", credits: 100 },
    });
    const extraction = {
      targetRole: "Backend Engineer",
      experienceLevel: "4 years",
      skills: ["Node.js"],
      projects: ["Queue Worker"],
      education: "B.Tech",
      resumeSummary: "Backend engineer.",
    };
    const upload = async () =>
      request(app)
        .post("/api/user/profile/resume")
        .set(await csrfHeaders([`token=${signAccessToken(user.id)}`]))
        .attach("resume", Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n"), {
          filename: "resume.pdf",
          contentType: "application/pdf",
        });

    mockExtractPdfText.mockResolvedValue("Priya Nair backend engineer resume text");
    mockAskAi.mockResolvedValueOnce(JSON.stringify(extraction));
    const first = await upload();
    expect(first.status).toBe(200);
    expect(mockSetCachedResume).toHaveBeenCalledWith(
      "Priya Nair backend engineer resume text",
      extraction,
      "profile",
    );

    mockAskAi.mockClear();
    mockGetCachedResume.mockResolvedValueOnce(extraction);
    const second = await upload();
    expect(second.status).toBe(200);
    expect(second.body.profile.targetRole).toBe("Backend Engineer");
    expect(mockAskAi).not.toHaveBeenCalled();
  });

  it("POST /api/user/profile/resume extracts structured profile without deducting credits", async () => {
    const user = await mockPrisma.user.create({
      data: { name: "Priya", email: "priya@example.com", credits: 100 },
    });

    mockExtractPdfText.mockResolvedValue(
      "Priya Nair - Senior Backend Engineer with 4 years of Node.js and PostgreSQL experience.",
    );
    mockAskAi.mockResolvedValue(
      JSON.stringify({
        targetRole: "Backend Engineer",
        experienceLevel: "4 years",
        skills: ["Node.js", "PostgreSQL", "Docker"],
        projects: ["Payments Gateway", "Queue Worker"],
        education: "B.Tech in Computer Science",
        resumeSummary: "Backend engineer focused on distributed APIs and PostgreSQL.",
      }),
    );

    const headers = await csrfHeaders([`token=${signAccessToken(user.id)}`]);
    const res = await request(app)
      .post("/api/user/profile/resume")
      .set(headers)
      .attach("resume", Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n"), {
        filename: "resume.pdf",
        contentType: "application/pdf",
      });

    expect(res.status).toBe(200);
    expect(res.body.completeness).toBe(100);
    expect(res.body.profile).toMatchObject({
      targetRole: "Backend Engineer",
      experienceLevel: "4 years",
      skills: ["Node.js", "PostgreSQL", "Docker"],
      projects: ["Payments Gateway", "Queue Worker"],
      education: "B.Tech in Computer Science",
    });

    const reloaded = await mockPrisma.user.findUnique({ where: { id: user.id } });
    expect(reloaded.credits).toBe(100);
    expect(reloaded.profileTargetRole).toBe("Backend Engineer");
  });

  it("PUT /api/user/profile validates bounds and persists manual edits", async () => {
    const user = await mockPrisma.user.create({
      data: { name: "Dev", email: "dev@example.com", credits: 100 },
    });

    const badRes = await request(app)
      .put("/api/user/profile")
      .set(await csrfHeaders([`token=${signAccessToken(user.id)}`]))
      .send({
        targetRole: "x".repeat(101),
      });

    expect(badRes.status).toBe(400);

    const okRes = await request(app)
      .put("/api/user/profile")
      .set(await csrfHeaders([`token=${signAccessToken(user.id)}`]))
      .send({
        targetRole: "Full Stack Engineer",
        experienceLevel: "2 years",
        skills: ["React", "Express"],
        projects: ["Mock Interview App"],
        education: "B.E. Software Engineering",
        resumeSummary: "Full stack developer building React and Node.js products.",
      });

    expect(okRes.status).toBe(200);
    expect(okRes.body.completeness).toBe(100);

    const currentRes = await request(app)
      .get("/api/user/current-user")
      .set("Cookie", [`token=${signAccessToken(user.id)}`]);

    expect(currentRes.status).toBe(200);
    expect(currentRes.body.profileCompleteness).toBe(100);
    expect(currentRes.body.profile.targetRole).toBe("Full Stack Engineer");
  });

  it("generateQuestion falls back to saved profile and avoids repeating recent questions", async () => {
    const user = await mockPrisma.user.create({
      data: {
        name: "Repeat Tester",
        email: "repeat@example.com",
        credits: 150,
        profileTargetRole: "Frontend Engineer",
        profileExperienceLevel: "3 years",
        profileSkills: ["React", "TypeScript"],
        profileProjects: ["Design System"],
        profileResumeSummary: "Frontend engineer specializing in React and accessibility.",
      },
    });

    const priorInterview = await mockPrisma.interview.create({
      data: {
        userId: user.id,
        role: "Frontend Engineer",
        experienceLevel: "3 years",
        interviewType: "Technical",
      },
    });
    await mockPrisma.question.create({
      data: {
        interviewId: priorInterview.id,
        questionText: "How do you optimize React rendering performance in large tables?",
        difficulty: "medium",
        timeLimit: 90,
        questionOrder: 1,
        category: "React",
      },
    });

    mockAskAi.mockResolvedValue(
      JSON.stringify({
        questions: [
          "How do you structure TypeScript generics for reusable form hooks in React applications?",
          "What accessibility attributes do you verify when building custom keyboard-navigable dropdown menus?",
          "How do you design token architecture in a shared component library across themes?",
          "Walk through how you debug hydration mismatches in modern React web applications.",
          "How would you architect incremental bundle splitting for a multi-route enterprise frontend?",
        ],
      }),
    );

    const res = await request(app)
      .post("/api/interview/generate-question")
      .set(await csrfHeaders([`token=${signAccessToken(user.id)}`]))
      .send({
        mode: "Technical",
        useSavedProfile: true,
      });

    expect(res.status).toBe(200);
    expect(res.body.role).toBe("Frontend Engineer");
    expect(res.body.experience).toBe("3 years");
    expect(res.body.questions).toHaveLength(5);

    const calledMessages = mockAskAi.mock.calls[0][0];
    const userPrompt = calledMessages.find((m) => m.role === "user")?.content || "";
    expect(userPrompt).toContain("Role:Frontend Engineer");
    expect(userPrompt).toContain("Avoid repeating these recently asked questions:");
    expect(userPrompt).toContain(
      "How do you optimize React rendering performance in large tables?",
    );
  });
});
