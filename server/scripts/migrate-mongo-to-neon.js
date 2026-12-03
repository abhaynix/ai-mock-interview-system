/**
 * Legacy MongoDB -> Neon PostgreSQL Migration Utility
 *
 * Usage:
 *   node scripts/migrate-mongo-to-neon.js --dry-run
 *   node scripts/migrate-mongo-to-neon.js
 *
 * Reads MONGODB_URL and DATABASE_URL from environment variables.
 * Never modifies or deletes source MongoDB documents.
 * Safe to re-run via deterministic SHA-256 -> UUID mappings.
 */

import "dotenv/config";
import crypto from "crypto";
import { PrismaClient } from "@prisma/client";

const isDryRun = process.argv.includes("--dry-run");

export function deterministicUuid(namespace, sourceId) {
  const hash = crypto
    .createHash("sha256")
    .update(`${namespace}:${String(sourceId)}`)
    .digest();
  // Format bytes as RFC 4122 v4-compatible UUID
  hash[6] = (hash[6] & 0x0f) | 0x40;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.toString("hex").slice(0, 32);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join("-");
}

function mapRole(role) {
  if (role === "admin" || role === "superadmin") return role;
  return "user";
}

function mapInterviewType(mode) {
  if (mode === "HR" || mode === "Behavioral") return "HR";
  if (mode === "SystemDesign" || mode === "System Design") return "SystemDesign";
  return "Technical";
}

function mapDifficulty(diff) {
  if (diff === "easy" || diff === "medium" || diff === "hard") return diff;
  return "medium";
}

async function runMigration() {
  const mongoUrl = process.env.MONGODB_URL;
  const databaseUrl = process.env.DATABASE_URL;

  if (!mongoUrl) {
    console.error("ERROR: MONGODB_URL is required to read legacy MongoDB data.");
    process.exit(1);
  }
  if (!isDryRun && !databaseUrl) {
    console.error("ERROR: DATABASE_URL is required to write to Neon PostgreSQL.");
    process.exit(1);
  }

  let MongoClient;
  try {
    ({ MongoClient } = await import("mongodb"));
  } catch {
    console.error(
      "ERROR: The 'mongodb' package is required for legacy migration. Install it temporarily with: npm install --no-save mongodb",
    );
    process.exit(1);
  }

  const mongoClient = new MongoClient(mongoUrl);
  const prisma = isDryRun ? null : new PrismaClient();

  const summary = {
    dryRun: isDryRun,
    users: { read: 0, migrated: 0, failed: 0 },
    resumes: { created: 0, failed: 0 },
    interviews: { read: 0, migrated: 0, skippedMissingUser: 0, failed: 0 },
    questions: { migrated: 0, failed: 0 },
    answers: { migrated: 0, failed: 0 },
    errors: [],
  };

  try {
    await mongoClient.connect();
    const db = mongoClient.db();

    if (!isDryRun) {
      await prisma.$connect();
    }

    const mongoUsers = await db.collection("users").find({}).toArray();
    const mongoInterviews = await db.collection("interviews").find({}).toArray();

    summary.users.read = mongoUsers.length;
    summary.interviews.read = mongoInterviews.length;

    const userIdMap = new Map();

    for (const doc of mongoUsers) {
      const oldId = String(doc._id);
      const newUserId = deterministicUuid("user", oldId);
      userIdMap.set(oldId, newUserId);

      if (isDryRun) {
        summary.users.migrated += 1;
        continue;
      }

      try {
        const email = String(doc.email || "").toLowerCase().trim();
        if (!email) {
          throw new Error("Missing email");
        }
        const credits = Math.max(0, Number.isFinite(Number(doc.credits)) ? Math.round(Number(doc.credits)) : 100);

        await prisma.$transaction(async (tx) => {
          await tx.user.upsert({
            where: { id: newUserId },
            update: {
              name: doc.name || email.split("@")[0],
              email,
              profileImage: doc.picture || null,
              firebaseUid: doc.firebaseUID || null,
              credits,
              role: mapRole(doc.role),
              isActive: doc.isActive !== false,
              lastLoginAt: doc.lastLoginAt ? new Date(doc.lastLoginAt) : null,
            },
            create: {
              id: newUserId,
              name: doc.name || email.split("@")[0],
              email,
              profileImage: doc.picture || null,
              firebaseUid: doc.firebaseUID || null,
              credits,
              role: mapRole(doc.role),
              isActive: doc.isActive !== false,
              lastLoginAt: doc.lastLoginAt ? new Date(doc.lastLoginAt) : null,
              createdAt: doc.createdAt ? new Date(doc.createdAt) : new Date(),
            },
          });

          await tx.creditTransaction.upsert({
            where: { idempotencyKey: `mongo-import-balance:${newUserId}` },
            update: {},
            create: {
              userId: newUserId,
              amount: credits,
              transactionType: "manual_adjustment",
              description: "Migrated credit balance from MongoDB",
              idempotencyKey: `mongo-import-balance:${newUserId}`,
              createdAt: doc.createdAt ? new Date(doc.createdAt) : new Date(),
            },
          });
        });

        summary.users.migrated += 1;
      } catch (err) {
        summary.users.failed += 1;
        summary.errors.push(`User ${oldId}: ${err.message}`);
      }
    }

    for (const doc of mongoInterviews) {
      const oldInterviewId = String(doc._id);
      const oldUserId = String(doc.userId);
      const mappedUserId = userIdMap.get(oldUserId);

      if (!mappedUserId) {
        summary.interviews.skippedMissingUser += 1;
        summary.errors.push(`Interview ${oldInterviewId}: orphaned userId ${oldUserId}`);
        continue;
      }

      const newInterviewId = deterministicUuid("interview", oldInterviewId);
      const hasResume = typeof doc.resumeText === "string" && doc.resumeText.trim() && doc.resumeText.trim() !== "None";
      const newResumeId = hasResume ? deterministicUuid("resume", oldInterviewId) : null;

      if (isDryRun) {
        if (hasResume) summary.resumes.created += 1;
        summary.interviews.migrated += 1;
        const qs = Array.isArray(doc.questions) ? doc.questions : [];
        summary.questions.migrated += qs.length;
        summary.answers.migrated += qs.filter((q) => q.answered || q.answer || q.feedback).length;
        continue;
      }

      try {
        await prisma.$transaction(async (tx) => {
          if (newResumeId) {
            await tx.resume.upsert({
              where: { id: newResumeId },
              update: {},
              create: {
                id: newResumeId,
                userId: mappedUserId,
                originalFileName: "migrated-resume.pdf",
                fileType: "application/pdf",
                fileSize: Buffer.byteLength(doc.resumeText, "utf8"),
                storageKey: null,
                extractedText: doc.resumeText,
                extractedSkills: Array.isArray(doc.skills) ? doc.skills : [],
                experienceSummary: doc.experience || null,
                projects: Array.isArray(doc.projects) ? doc.projects : [],
                analyzedRole: doc.role || null,
                createdAt: doc.createdAt ? new Date(doc.createdAt) : new Date(),
              },
            });
            summary.resumes.created += 1;
          }

          const questions = Array.isArray(doc.questions) ? doc.questions : [];
          const answeredQuestions = questions.filter((q) => Boolean(q.answer && String(q.answer).trim())).length;
          const totalScore = questions.reduce((sum, q) => sum + (Number(q.score) || 0), 0);
          const averageScore = Number.isFinite(Number(doc.finalScore))
            ? Number(doc.finalScore)
            : questions.length
              ? totalScore / questions.length
              : 0;
          const createdAt = doc.createdAt ? new Date(doc.createdAt) : new Date();
          const completedAt = doc.completedAt ? new Date(doc.completedAt) : null;
          const duration =
            completedAt && createdAt
              ? Math.max(0, Math.round((completedAt.getTime() - createdAt.getTime()) / 1000))
              : 0;

          await tx.interview.upsert({
            where: { id: newInterviewId },
            update: {
              status: doc.status === "complete" ? "complete" : "Incomplete",
              answeredQuestions,
              averageScore,
              totalScore,
              duration,
              completedAt,
            },
            create: {
              id: newInterviewId,
              userId: mappedUserId,
              resumeId: newResumeId,
              role: doc.role || "General",
              experienceLevel: doc.experience || "Unspecified",
              interviewType: mapInterviewType(doc.mode),
              status: doc.status === "complete" ? "complete" : "Incomplete",
              totalQuestions: questions.length,
              answeredQuestions,
              averageScore,
              totalScore,
              duration,
              generationKey: doc.generationKey || null,
              skillsSnapshot: Array.isArray(doc.skills) ? doc.skills : [],
              projectsSnapshot: Array.isArray(doc.projects) ? doc.projects : [],
              startedAt: createdAt,
              completedAt,
              createdAt,
            },
          });

          for (let i = 0; i < questions.length; i++) {
            const q = questions[i];
            const newQuestionId = deterministicUuid("question", `${oldInterviewId}:${i}`);

            await tx.question.upsert({
              where: { id: newQuestionId },
              update: {},
              create: {
                id: newQuestionId,
                interviewId: newInterviewId,
                questionText: q.question || "",
                difficulty: mapDifficulty(q.difficulty),
                timeLimit: Number(q.timeLimit) > 0 ? Number(q.timeLimit) : 60,
                questionOrder: i,
                category: mapInterviewType(doc.mode),
                createdAt,
              },
            });
            summary.questions.migrated += 1;

            if (q.answered || q.answer || q.feedback) {
              const newAnswerId = deterministicUuid("answer", `${oldInterviewId}:${i}`);
              const hasText = Boolean(q.answer && String(q.answer).trim());
              const status = !hasText
                ? "unanswered"
                : q.feedback === "Time limit exceeded"
                  ? "timed_out"
                  : "evaluated";

              await tx.answer.upsert({
                where: { questionId: newQuestionId },
                update: {},
                create: {
                  id: newAnswerId,
                  questionId: newQuestionId,
                  userId: mappedUserId,
                  answerText: q.answer || "",
                  answerType: "text",
                  score: Math.max(0, Math.min(10, Math.round(Number(q.score) || 0))),
                  technicalAccuracy: Math.max(0, Math.min(10, Math.round(Number(q.technicalAccuracy ?? q.correctness) || 0))),
                  relevance: Math.max(0, Math.min(10, Math.round(Number(q.relevance ?? q.correctness) || 0))),
                  completeness: Math.max(0, Math.min(10, Math.round(Number(q.completeness ?? q.correctness) || 0))),
                  communicationQuality: Math.max(0, Math.min(10, Math.round(Number(q.communication) || 0))),
                  confidence: Math.max(0, Math.min(10, Math.round(Number(q.confidence) || 0))),
                  feedback: q.feedback || "",
                  strengths: Array.isArray(q.strengths) ? q.strengths : [],
                  weaknesses: Array.isArray(q.weaknesses) ? q.weaknesses : [],
                  suggestions: Array.isArray(q.suggestions) ? q.suggestions : [],
                  suggestedAnswer: q.suggestedAnswer || "",
                  status,
                  submittedAt: completedAt || createdAt,
                  createdAt,
                },
              });
              summary.answers.migrated += 1;
            }
          }
        });

        summary.interviews.migrated += 1;
      } catch (err) {
        summary.interviews.failed += 1;
        summary.errors.push(`Interview ${oldInterviewId}: ${err.message}`);
      }
    }

    console.log("Migration summary:", JSON.stringify(summary, null, 2));
  } finally {
    await mongoClient.close();
    if (prisma) {
      await prisma.$disconnect();
    }
  }
}

runMigration().catch((err) => {
  console.error("Migration failed:", err.message);
  process.exit(1);
});
