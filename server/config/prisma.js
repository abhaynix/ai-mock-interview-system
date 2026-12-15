import { PrismaClient } from "@prisma/client";
import { createMockPrisma } from "../__tests__/helpers/mockPrisma.js";

const globalForPrisma = globalThis;

export const DEMO_USER_ID = "00000000-0000-4000-8000-000000000001";
const DEMO_INTERVIEW_ID = "00000000-0000-4000-8000-000000000101";

async function seedMockDatabase(mockClient) {
  const existing = await mockClient.user.findUnique({ where: { id: DEMO_USER_ID } });
  if (existing) return;

  const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
  const completedAt = new Date(twoDaysAgo.getTime() + 18 * 60 * 1000);

  await mockClient.user.create({
    data: {
      id: DEMO_USER_ID,
      name: "Alex Rivera",
      email: "demo@prepwise.ai",
      profileImage: "",
      credits: 150,
      role: "user",
      isActive: true,
      referralCode: "DEMO2026",
      referralCodeExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      lastLoginAt: new Date(),
      createdAt: twoDaysAgo,
    },
  });

  await mockClient.creditTransaction.create({
    data: {
      userId: DEMO_USER_ID,
      amount: 200,
      transactionType: "initial_grant",
      description: "Welcome credit grant",
      idempotencyKey: `initial-grant:${DEMO_USER_ID}`,
      createdAt: twoDaysAgo,
    },
  });

  await mockClient.interview.create({
    data: {
      id: DEMO_INTERVIEW_ID,
      userId: DEMO_USER_ID,
      role: "Frontend Engineer",
      experienceLevel: "3 years",
      interviewType: "Technical",
      status: "complete",
      totalQuestions: 3,
      answeredQuestions: 3,
      averageScore: 8.3,
      totalScore: 25,
      duration: 1080,
      skillsSnapshot: ["React", "TypeScript", "CSS", "Web Performance"],
      projectsSnapshot: ["Interactive Analytics Dashboard"],
      startedAt: twoDaysAgo,
      completedAt,
      createdAt: twoDaysAgo,
    },
  });

  const sampleQuestions = [
    {
      text: "How do you diagnose and prevent unnecessary re-renders in a large React application?",
      difficulty: "easy",
      timeLimit: 60,
      answer:
        "I start with React DevTools Profiler to identify which components re-render and why, then stabilize props with useCallback or useMemo, split context providers, and memoize expensive leaf components.",
      score: 9,
      technicalAccuracy: 9,
      relevance: 9,
      completeness: 8,
      communicationQuality: 9,
      confidence: 9,
      feedback: "Strong, systematic approach that prioritizes profiling before applying targeted memoization.",
      strengths: ["Profiles before optimizing", "Clear understanding of context splitting"],
      weaknesses: ["Could mention state colocation"],
      suggestions: ["Explain when memoization overhead outweighs benefits"],
      suggestedAnswer:
        "Begin with React DevTools Profiler to pinpoint expensive renders, colocate state closer to where it is consumed, split high-churn context values, and apply React.memo selectively.",
    },
    {
      text: "Can you explain how browser rendering works from receiving HTML to painting pixels on screen?",
      difficulty: "medium",
      timeLimit: 90,
      answer:
        "The browser parses HTML into the DOM and CSS into the CSSOM, merges them into a render tree, computes layout geometry, paints layers, and composites them on the GPU.",
      score: 8,
      technicalAccuracy: 8,
      relevance: 9,
      completeness: 8,
      communicationQuality: 8,
      confidence: 8,
      feedback: "Accurate walkthrough of the critical rendering path with crisp terminology.",
      strengths: ["Covers DOM, CSSOM, layout, paint, and composite"],
      weaknesses: ["Did not discuss layout thrashing"],
      suggestions: ["Tie transform/opacity animations to compositor-only updates"],
      suggestedAnswer:
        "HTML builds the DOM and CSS builds the CSSOM; combining them produces the render tree, followed by layout, paint, and GPU compositing—so animating transform and opacity avoids costly reflows.",
    },
    {
      text: "How would you design resilient client-side state and caching for an offline-capable web app?",
      difficulty: "hard",
      timeLimit: 120,
      answer:
        "I would pair a normalized cache with stale-while-revalidate fetching, persist mutations in IndexedDB with an outbound sync queue, and reconcile conflicts using timestamps or server versioning.",
      score: 8,
      technicalAccuracy: 8,
      relevance: 8,
      completeness: 8,
      communicationQuality: 8,
      confidence: 8,
      feedback: "Practical offline-first architecture covering caching, mutation queuing, and conflict handling.",
      strengths: ["Concrete sync queue strategy", "Addresses conflict resolution"],
      weaknesses: ["Could elaborate on optimistic rollback UX"],
      suggestions: ["Discuss idempotency keys for retried network requests"],
      suggestedAnswer:
        "Combine stale-while-revalidate caching with an IndexedDB mutation queue, attach idempotency keys to queued writes, and surface clear conflict resolution and rollback states in the UI.",
    },
  ];

  for (let idx = 0; idx < sampleQuestions.length; idx++) {
    const item = sampleQuestions[idx];
    const q = await mockClient.question.create({
      data: {
        interviewId: DEMO_INTERVIEW_ID,
        questionText: item.text,
        difficulty: item.difficulty,
        timeLimit: item.timeLimit,
        questionOrder: idx,
        category: "Technical",
        createdAt: twoDaysAgo,
      },
    });
    await mockClient.answer.create({
      data: {
        questionId: q.id,
        userId: DEMO_USER_ID,
        answerText: item.answer,
        answerType: "text",
        score: item.score,
        technicalAccuracy: item.technicalAccuracy,
        relevance: item.relevance,
        completeness: item.completeness,
        communicationQuality: item.communicationQuality,
        confidence: item.confidence,
        feedback: item.feedback,
        strengths: item.strengths,
        weaknesses: item.weaknesses,
        suggestions: item.suggestions,
        suggestedAnswer: item.suggestedAnswer,
        status: "evaluated",
        submittedAt: completedAt,
      },
    });
  }
}

let activeClient = globalForPrisma.__prismaClient || null;
let usingMock = Boolean(globalForPrisma.__prismaUsingMock);

function getOrCreateClient() {
  if (activeClient) return activeClient;

  if (!process.env.DATABASE_URL) {
    activeClient = createMockPrisma();
    usingMock = true;
    globalForPrisma.__prismaClient = activeClient;
    globalForPrisma.__prismaUsingMock = true;
    void seedMockDatabase(activeClient);
    return activeClient;
  }

  try {
    activeClient = new PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
    });
    usingMock = false;
  } catch (error) {
    console.warn("[AI Studio] Failed to construct PrismaClient — using in-memory mock:", error.message);
    activeClient = createMockPrisma();
    usingMock = true;
    void seedMockDatabase(activeClient);
  }

  if (process.env.NODE_ENV !== "production") {
    globalForPrisma.__prismaClient = activeClient;
    globalForPrisma.__prismaUsingMock = usingMock;
  }
  return activeClient;
}

export const prisma = new Proxy(
  {},
  {
    get(_target, prop) {
      const client = getOrCreateClient();
      const value = client[prop];
      return typeof value === "function" ? value.bind(client) : value;
    },
  },
);

export function isUsingMockDatabase() {
  return usingMock;
}

export async function connectDB() {
  if (!process.env.DATABASE_URL) {
    console.warn("[AI Studio] DATABASE_URL not set — running with in-memory mock database.");
    activeClient = createMockPrisma();
    usingMock = true;
    globalForPrisma.__prismaClient = activeClient;
    globalForPrisma.__prismaUsingMock = true;
    await seedMockDatabase(activeClient);
    return;
  }

  try {
    const client = getOrCreateClient();
    await client.$connect();
    await client.$queryRaw`SELECT 1`;
    console.log("PostgreSQL connected via Prisma");
  } catch (error) {
    console.warn(
      `[AI Studio] PostgreSQL unreachable (${error.message}) — falling back to in-memory mock database.`,
    );
    activeClient = createMockPrisma();
    usingMock = true;
    globalForPrisma.__prismaClient = activeClient;
    globalForPrisma.__prismaUsingMock = true;
    await seedMockDatabase(activeClient);
  }
}

export async function checkDatabaseHealth() {
  if (usingMock) {
    return { ok: true, mode: "in-memory" };
  }
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

export async function disconnectDB() {
  if (activeClient?.$disconnect) {
    await activeClient.$disconnect();
  }
}

export default prisma;
