import fs from "fs";
import path from "path";
import prisma from "../config/prisma.js";
import { isValidUuid } from "../config/token.js";
import { askAi, parseAiJson, transcribeAudio } from "../services/openRouter.service.js";
import { applyRetryAfter } from "../utils/retryAfter.js";
import { cacheResumeExtraction, getCachedResumeExtraction } from "../services/resumeCache.js";
import { extractPdfText } from "../services/pdfText.js";

const UPLOAD_ROOT = path.resolve(process.cwd(), "public");

const MAX_LIST_ITEMS = 15;
const MAX_TEXT_LENGTH = 100;
const MAX_RESUME_TEXT_LENGTH = 100000;
const INTERVIEW_CREDIT_COST = 50;
const QUESTION_DIFFICULTIES = ["easy", "easy", "medium", "medium", "hard"];
const QUESTION_TIME_LIMITS = [60, 60, 90, 90, 120];

class InsufficientCreditsError extends Error {
  constructor() {
    super("Not enough credits. Minimum 50 required");
    this.status = 400;
  }
}

const toCleanList = (value, maxItems = MAX_LIST_ITEMS, maxLen = MAX_TEXT_LENGTH) =>
  (Array.isArray(value) ? value : [])
    .filter((item) => typeof item === "string")
    .map((item) => item.trim().replace(/[<>]/g, "").slice(0, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);

const toCleanText = (value, maxLen = MAX_TEXT_LENGTH) =>
  typeof value === "string" ? value.trim().replace(/[<>]/g, "").slice(0, maxLen) : "";

const sanitizeScore = (val) => {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(10, Math.round(num)));
};

const getSafeUploadPath = (inputPath) => {
  if (!inputPath || typeof inputPath !== "string") return null;
  const resolvedPath = path.resolve(process.cwd(), inputPath);
  const relative = path.relative(UPLOAD_ROOT, resolvedPath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    return null;
  }
  return resolvedPath;
};

const cleanupUploadedFile = (filepath) => {
  if (!filepath) return;
  try {
    if (fs.existsSync(filepath)) {
      fs.unlinkSync(filepath);
    }
  } catch (err) {
    console.error("Failed to remove temporary upload file:", err.message);
  }
};

const dedupeStrings = (items, limit = 10) => {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    const key = trimmed.toLowerCase();
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= limit) break;
  }
  return out;
};

const serializeQuestionForClient = (q) => ({
  id: q.id,
  _id: q.id,
  question: q.questionText,
  difficulty: q.difficulty,
  timeLimit: q.timeLimit,
  questionOrder: q.questionOrder,
  category: q.category,
  answer: q.answer?.answerText || "",
  answered: q.answer ? q.answer.status !== "unanswered" : false,
  score: q.answer?.score ?? 0,
  feedback: q.answer?.feedback || "",
});

const buildReportPayload = (interview, completedAtOverride = null) => {
  const questions = Array.isArray(interview.questions) ? interview.questions : [];
  const totalQuestions = questions.length;

  let totalScore = 0;
  let totalConfidence = 0;
  let totalCommunication = 0;
  let totalCorrectness = 0;
  let totalTechnicalAccuracy = 0;
  let totalRelevance = 0;
  let totalCompleteness = 0;

  for (const q of questions) {
    const ans = q.answer;
    totalScore += Number(ans?.score) || 0;
    totalConfidence += Number(ans?.confidence) || 0;
    totalCommunication += Number(ans?.communicationQuality) || 0;
    const tech = Number(ans?.technicalAccuracy) || 0;
    totalCorrectness += tech;
    totalTechnicalAccuracy += tech;
    totalRelevance += Number(ans?.relevance) || 0;
    totalCompleteness += Number(ans?.completeness) || 0;
  }

  const finalScore = totalQuestions ? totalScore / totalQuestions : 0;
  const avgConfidence = totalQuestions ? totalConfidence / totalQuestions : 0;
  const avgCommunication = totalQuestions ? totalCommunication / totalQuestions : 0;
  const avgCorrectness = totalQuestions ? totalCorrectness / totalQuestions : 0;
  const avgTechnicalAccuracy = totalQuestions ? totalTechnicalAccuracy / totalQuestions : 0;
  const avgRelevance = totalQuestions ? totalRelevance / totalQuestions : 0;
  const avgCompleteness = totalQuestions ? totalCompleteness / totalQuestions : 0;

  const completedAt = completedAtOverride || interview.completedAt || new Date();
  const startedAtMs = interview.startedAt
    ? new Date(interview.startedAt).getTime()
    : new Date(interview.createdAt || completedAt).getTime();
  const completedAtMs = new Date(completedAt).getTime();

  const answeredQuestions = questions.filter((q) =>
    Boolean(q.answer?.answerText && String(q.answer.answerText).trim()),
  ).length;
  const unansweredQuestions = Math.max(0, totalQuestions - answeredQuestions);

  const overallStrengths = dedupeStrings(
    questions.flatMap((q) => (Array.isArray(q.answer?.strengths) ? q.answer.strengths : [])),
  );
  const areasToImprove = dedupeStrings(
    questions.flatMap((q) => (Array.isArray(q.answer?.weaknesses) ? q.answer.weaknesses : [])),
  );
  const recommendedTopics = dedupeStrings(
    questions.flatMap((q) => (Array.isArray(q.answer?.suggestions) ? q.answer.suggestions : [])),
  );

  const questionWiseScore = questions.map((q) => {
    const ans = q.answer;
    const strengths = Array.isArray(ans?.strengths) ? ans.strengths : [];
    const weaknesses = Array.isArray(ans?.weaknesses) ? ans.weaknesses : [];
    const suggestions = Array.isArray(ans?.suggestions) ? ans.suggestions : [];
    return {
      id: q.id,
      _id: q.id,
      question: q.questionText,
      answer: ans?.answerText || "",
      score: Number.isFinite(Number(ans?.score)) ? Number(ans.score) : 0,
      confidence: Number.isFinite(Number(ans?.confidence)) ? Number(ans.confidence) : 0,
      communication: Number.isFinite(Number(ans?.communicationQuality))
        ? Number(ans.communicationQuality)
        : 0,
      correctness: Number.isFinite(Number(ans?.technicalAccuracy))
        ? Number(ans.technicalAccuracy)
        : 0,
      technicalAccuracy: Number.isFinite(Number(ans?.technicalAccuracy))
        ? Number(ans.technicalAccuracy)
        : 0,
      relevance: Number.isFinite(Number(ans?.relevance)) ? Number(ans.relevance) : 0,
      completeness: Number.isFinite(Number(ans?.completeness)) ? Number(ans.completeness) : 0,
      strengths,
      weaknesses,
      suggestions,
      suggestedAnswer: ans?.suggestedAnswer || "",
      feedback: ans?.feedback || "No feedback available",
      answered: Boolean(ans?.answerText && String(ans.answerText).trim()),
      difficulty: q.difficulty,
      timeLimit: q.timeLimit,
    };
  });

  return {
    id: interview.id,
    _id: interview.id,
    interviewId: interview.id,
    finalScore: Number(finalScore).toFixed(1),
    totalScore,
    maxScore: totalQuestions * 10,
    confidence: Number(avgConfidence).toFixed(1),
    communication: Number(avgCommunication).toFixed(1),
    correctness: Number(avgCorrectness).toFixed(1),
    technicalAccuracy: Number(avgTechnicalAccuracy).toFixed(1),
    relevance: Number(avgRelevance).toFixed(1),
    completeness: Number(avgCompleteness).toFixed(1),
    questionWiseScore,
    questions: questionWiseScore,
    totalQuestions,
    answeredQuestions,
    unansweredQuestions,
    durationSeconds: interview.duration || Math.max(0, Math.round((completedAtMs - startedAtMs) / 1000)),
    overallStrengths,
    areasToImprove,
    recommendedTopics,
    status: interview.status,
    role: interview.role,
    experience: interview.experienceLevel,
    mode: interview.interviewType,
    completedAt,
    createdAt: interview.createdAt,
  };
};

export const analyzeResume = async (req, res) => {
  const filepath = req.file?.path ? getSafeUploadPath(req.file.path) : null;

  try {
    if (req.file?.path && !filepath) {
      return res.status(400).json({ message: "Invalid resume upload path" });
    }

    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { id: true, isActive: true },
    });
    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }
    if (user.isActive === false) {
      return res.status(403).json({ message: "This account has been deactivated." });
    }

    if (!req.file || (!req.file.buffer && !filepath)) {
      return res.status(400).json({ message: "Resume required" });
    }

    const fileBuffer = req.file.buffer
      ? req.file.buffer
      : await fs.promises.readFile(filepath);
    if (fileBuffer.subarray(0, 5).toString("utf8") !== "%PDF-") {
      return res.status(400).json({ message: "Only PDF files are allowed" });
    }

    // Parsed in a worker thread so uploads do not stall other requests
    const resumeText = (await extractPdfText(fileBuffer)).slice(0, MAX_RESUME_TEXT_LENGTH);

    if (!resumeText) {
      return res.status(422).json({ message: "Could not extract text from PDF" });
    }

    const messages = [
      {
        role: "system",
        content:
          "Extract structured data from resume. Return strictly JSON: " +
          '{"role": "string", "experience": "string", "projects": ["project1"], "skills": ["skill1"]}. ' +
          'Rules: "role" is a job title under 100 characters. "experience" is a short phrase such as ' +
          '"2 years" or "Fresher", under 100 characters - not a description. "projects" and "skills" ' +
          "are each at most 15 of the most relevant entries, every entry a string under 100 characters.",
      },
      {
        role: "user",
        content: resumeText,
      },
    ];

    let parsed = await getCachedResumeExtraction(resumeText);
    if (!parsed) {
      const aiResponse = await askAi(messages);
      parsed = parseAiJson(aiResponse);

      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return res.status(502).json({
          message: "Resume analysis service returned an invalid response. Please try again.",
        });
      }
      await cacheResumeExtraction(resumeText, parsed);
    }

    const analyzedRole = toCleanText(parsed.role);
    const experienceSummary = toCleanText(parsed.experience);
    const projects = toCleanList(parsed.projects);
    const skills = toCleanList(parsed.skills);

    const resumeRecord = await prisma.resume.create({
      data: {
        userId: user.id,
        originalFileName: path.basename(req.file.originalname || "resume.pdf").slice(0, 255),
        fileType: req.file.mimetype || "application/pdf",
        fileSize: req.file.size || fileBuffer.length,
        storageKey: null,
        extractedText: resumeText,
        extractedSkills: skills,
        experienceSummary,
        projects,
        analyzedRole,
      },
    });

    return res.status(200).json({
      resumeId: resumeRecord.id,
      role: analyzedRole,
      experience: experienceSummary,
      projects,
      skills,
      resumeText,
    });
  } catch (error) {
    console.error("Resume analysis error:", error.message);

    if (error?.name === "PdfBusyError") {
      return res.status(503).json({ message: "Server is busy. Please try again in a moment." });
    }

    if (["InvalidPDFException", "PasswordException", "PdfTimeoutError"].includes(error?.name) || /Invalid PDF/i.test(error.message || "")) {
      return res.status(422).json({ message: "Could not read the PDF. Please upload a valid PDF resume." });
    }

    if (error?.status === 429) {
      return res.status(429).json({
        message: "AI quota exceeded. Please try again later.",
        ...(process.env.NODE_ENV !== "production" && { error: error.upstreamMessage }),
      });
    }

    if (error?.status === 503 || error?.status === 504 || error?.status === 502) {
      applyRetryAfter(res, error);
      return res.status(error.status).json({
        message: "Resume analysis service is unavailable. Please try again.",
        ...(process.env.NODE_ENV !== "production" && {
          error: error.upstreamMessage || error.message,
        }),
      });
    }

    const isUpstream =
      error instanceof SyntaxError || /API Error|empty response/i.test(error.message || "");
    const status = isUpstream ? 502 : 500;
    const message = isUpstream
      ? "Resume analysis service is unavailable. Please try again."
      : "Failed to analyze resume";

    return res.status(status).json({
      message,
      ...(process.env.NODE_ENV !== "production" && {
        error: error.upstreamMessage || error.message,
      }),
    });
  } finally {
    cleanupUploadedFile(filepath);
  }
};

export const generateQuestion = async (req, res) => {
  try {
    const {
      role: rawRole,
      experience: rawExperience,
      mode: rawMode,
      projects,
      skills,
      resumeText,
      resumeId,
      requestId,
      useSavedProfile,
    } = req.body || {};

    if (rawRole !== undefined && (typeof rawRole !== "string" || rawRole.trim().length > MAX_TEXT_LENGTH)) {
      return res.status(400).json({ message: "Role is required and must be under 100 characters." });
    }
    if (
      rawExperience !== undefined &&
      (typeof rawExperience !== "string" || rawExperience.trim().length > MAX_TEXT_LENGTH)
    ) {
      return res.status(400).json({ message: "Experience is required and must be under 100 characters." });
    }
    const mode = typeof rawMode === "string" ? rawMode.trim() : "";

    const allowedModes = ["Technical", "Behavioral", "System Design", "HR", "SystemDesign"];
    if (!mode || !allowedModes.includes(mode)) {
      return res.status(400).json({ message: "Invalid or missing interview mode." });
    }
    if (requestId !== undefined && (typeof requestId !== "string" || !requestId.trim() || requestId.length > 100)) {
      return res.status(400).json({ message: "Invalid request ID." });
    }
    if (resumeId !== undefined && resumeId !== null && !isValidUuid(resumeId)) {
      return res.status(400).json({ message: "Invalid resume ID." });
    }

    if (
      projects !== undefined &&
      (!Array.isArray(projects) ||
        projects.length > MAX_LIST_ITEMS ||
        projects.some((p) => typeof p !== "string" || p.length > MAX_TEXT_LENGTH))
    ) {
      return res.status(400).json({
        message: "Projects must be an array of up to 15 strings (max 100 chars each).",
      });
    }
    if (
      skills !== undefined &&
      (!Array.isArray(skills) ||
        skills.length > MAX_LIST_ITEMS ||
        skills.some((s) => typeof s !== "string" || s.length > MAX_TEXT_LENGTH))
    ) {
      return res.status(400).json({
        message: "Skills must be an array of up to 15 strings (max 100 chars each).",
      });
    }
    if (resumeText !== undefined && (typeof resumeText !== "string" || resumeText.length > MAX_RESUME_TEXT_LENGTH)) {
      return res.status(400).json({ message: "Resume text must be a string under 100k characters." });
    }

    let dbMode = mode;
    if (mode === "Behavioral") dbMode = "HR";
    if (mode === "System Design") dbMode = "SystemDesign";

    const userPreCheck = await prisma.user.findUnique({
      where: { id: req.userId },
      select: {
        id: true,
        name: true,
        credits: true,
        isActive: true,
        profileTargetRole: true,
        profileExperienceLevel: true,
        profileSkills: true,
        profileProjects: true,
        profileResumeSummary: true,
      },
    });

    if (!userPreCheck) {
      return res.status(404).json({ message: "User not found." });
    }
    if (userPreCheck.isActive === false) {
      return res.status(403).json({ message: "This account has been deactivated." });
    }

    const role =
      (typeof rawRole === "string" ? rawRole.trim() : "") ||
      (typeof userPreCheck.profileTargetRole === "string" ? userPreCheck.profileTargetRole.trim() : "");
    const experience =
      (typeof rawExperience === "string" ? rawExperience.trim() : "") ||
      (typeof userPreCheck.profileExperienceLevel === "string"
        ? userPreCheck.profileExperienceLevel.trim()
        : "");

    if (!role || role.length > MAX_TEXT_LENGTH) {
      return res.status(400).json({ message: "Role is required and must be under 100 characters." });
    }
    if (!experience || experience.length > MAX_TEXT_LENGTH) {
      return res.status(400).json({ message: "Experience is required and must be under 100 characters." });
    }

    const cleanRequestId = typeof requestId === "string" ? requestId.trim() : null;
    if (cleanRequestId) {
      const prior = await prisma.interview.findUnique({
        where: {
          userId_generationKey: { userId: req.userId, generationKey: cleanRequestId },
        },
        include: {
          questions: { orderBy: { questionOrder: "asc" }, include: { answer: true } },
        },
      });
      if (prior) {
        return res.json({
          interviewId: prior.id,
          questions: prior.questions.map(serializeQuestionForClient),
          userName: userPreCheck.name,
          creditLeft: userPreCheck.credits,
          role: prior.role,
          experience: prior.experienceLevel,
          mode: prior.interviewType,
        });
      }
    }

    if (userPreCheck.credits < INTERVIEW_CREDIT_COST) {
      return res.status(400).json({ message: "Not enough credits. Minimum 50 required" });
    }

    let validResumeId = null;
    let resumeRecord = null;
    if (resumeId) {
      resumeRecord = await prisma.resume.findUnique({
        where: { id: resumeId },
        select: { id: true, userId: true, extractedText: true },
      });
      if (!resumeRecord || resumeRecord.userId !== req.userId) {
        return res.status(403).json({ message: "Unauthorized resume reference." });
      }
      validResumeId = resumeRecord.id;
    }

    const shouldUseSaved = Boolean(useSavedProfile);
    const cleanProjects = toCleanList(
      projects !== undefined && !(shouldUseSaved && projects.length === 0)
        ? projects
        : userPreCheck.profileProjects,
    );
    const cleanSkills = toCleanList(
      skills !== undefined && !(shouldUseSaved && skills.length === 0)
        ? skills
        : userPreCheck.profileSkills,
    );
    const projectText = cleanProjects.length ? cleanProjects.join(", ") : "None";
    const skillText = cleanSkills.length ? cleanSkills.join(", ") : "None";
    const safeResume =
      resumeText?.trim() ||
      resumeRecord?.extractedText ||
      (typeof userPreCheck.profileResumeSummary === "string"
        ? userPreCheck.profileResumeSummary.trim()
        : "") ||
      "None";

    const recentInterviews = await prisma.interview.findMany({
      where: { userId: req.userId },
      orderBy: { createdAt: "desc" },
      take: 5,
      include: {
        questions: {
          orderBy: { questionOrder: "asc" },
          select: { questionText: true },
        },
      },
    });
    const recentQuestions = [];
    for (const prev of recentInterviews) {
      for (const q of prev.questions || []) {
        if (q?.questionText) {
          recentQuestions.push(q.questionText);
          if (recentQuestions.length >= 15) break;
        }
      }
      if (recentQuestions.length >= 15) break;
    }

    const avoidRepeatBlock = recentQuestions.length
      ? `\n    Avoid repeating these recently asked questions:\n    - ${recentQuestions.join("\n    - ")}`
      : "";

    const userPrompt = `
    Role:${role}
    Experience:${experience}
    InterviewMode:${mode}
    Projects:${projectText}
    Skills:${skillText}
    Resume:${safeResume}${avoidRepeatBlock}`;

    const messages = [
      {
        role: "system",
        content: `You are a real human interviewer conducting a professional interview.
                  Speak in simple natural English as if you are directly talking to the candidate.
                  Generate EXACTLY 5 interview questions strictly in this mode: ${mode}.
                  Strict Rules:
                  - Each question must contain between 15 and 25 words.
                  - Each question must be a single complete sentence.
                  - Do NOT number them.
                  - Do NOT add explanations.
                  - Keep language simple and conversational.
                  - Questions must feel practical and realistic.

                  Difficulty progression:
                  Question 1 - easy
                  Question 2 - easy
                  Question 3 - medium
                  Question 4 - medium
                  Question 5 - hard

                  Mode-specific focus:
                  - "Technical": core language/framework/DSA/system implementation questions relevant to the role and the candidate's listed skills
                  - "Behavioral" / "HR": STAR-format situational questions probing collaboration, conflict, ownership, and past project decisions — reference specific projects from the candidate's resume where possible
                  - "System Design" / "SystemDesign": architecture, scalability, trade-off, and design-decision questions scoped to the candidate's experience level
                  Calibration rules:
                  - Difficulty must match the stated experience level (${experience}). Junior/fresher-level experience gets fundamentals and guided-depth questions. Senior-level experience gets trade-off, scale, and ambiguous open-ended questions.
                  - If Projects, Skills, or Resume are provided (not "None"), at least 2 of the 5 questions must directly reference the candidate's actual projects or skills.
                  - Do not repeat the same underlying concept twice across the 5 questions.
                  - Questions must be answerable in a spoken interview.
                  - Do not include answers, hints, or explanations — questions only.
                  Return STRICTLY valid JSON, no markdown, no code fences, no prose before or after:
                  {"questions": ["question1", "question2", "question3", "question4", "question5"]}`,
      },
      {
        role: "user",
        content: userPrompt,
      },
    ];

    const aiResponse = await askAi(messages);

    if (!aiResponse || !aiResponse.trim()) {
      return res.status(502).json({ message: "Failed to generate questions from AI" });
    }

    const cleanedResponse = aiResponse
      .replace(/^\s*```(?:json)?\s*/i, "")
      .replace(/\s*```\s*$/i, "")
      .trim();

    let rawQuestions;
    try {
      const parsed = JSON.parse(cleanedResponse);
      rawQuestions = Array.isArray(parsed) ? parsed : parsed?.questions;
    } catch {
      if (/^\s*[{[]/.test(cleanedResponse)) {
        return res.status(502).json({
          message: "The AI returned an invalid set of questions. Please try again.",
        });
      }
      rawQuestions = cleanedResponse.split("\n");
    }

    const questionsArray = (Array.isArray(rawQuestions) ? rawQuestions : [])
      .filter((q) => typeof q === "string")
      .map((q) => q.trim())
      .filter((q) => q.length >= 2 && q.length <= 500 && !/^[{}\[\]]+$/.test(q))
      .slice(0, 5);

    if (questionsArray.length !== 5) {
      return res.status(502).json({
        message: "The AI returned an invalid set of questions. Please try again.",
      });
    }

    const txResult = await prisma.$transaction(async (tx) => {
      const deducted = await tx.user.updateMany({
        where: {
          id: req.userId,
          isActive: true,
          credits: { gte: INTERVIEW_CREDIT_COST },
        },
        data: {
          credits: { decrement: INTERVIEW_CREDIT_COST },
        },
      });

      if (deducted.count === 0) {
        throw new InsufficientCreditsError();
      }

      const updatedUser = await tx.user.findUnique({
        where: { id: req.userId },
        select: { id: true, name: true, credits: true },
      });

      const interview = await tx.interview.create({
        data: {
          userId: req.userId,
          resumeId: validResumeId,
          role,
          experienceLevel: experience,
          interviewType: dbMode,
          status: "Incomplete",
          totalQuestions: questionsArray.length,
          generationKey: cleanRequestId,
          skillsSnapshot: cleanSkills,
          projectsSnapshot: cleanProjects,
        },
      });

      const createdQuestions = [];
      for (let index = 0; index < questionsArray.length; index++) {
        const q = await tx.question.create({
          data: {
            interviewId: interview.id,
            questionText: questionsArray[index],
            difficulty: QUESTION_DIFFICULTIES[index],
            timeLimit: QUESTION_TIME_LIMITS[index],
            questionOrder: index,
            category: dbMode,
          },
        });
        createdQuestions.push(q);
      }

      await tx.creditTransaction.create({
        data: {
          userId: req.userId,
          interviewId: interview.id,
          amount: -INTERVIEW_CREDIT_COST,
          transactionType: "interview_deduction",
          description: `Mock interview started (${role} · ${dbMode})`,
          idempotencyKey: cleanRequestId
            ? `interview-deduct:${req.userId}:${cleanRequestId}`
            : `interview-deduct:${interview.id}`,
        },
      });

      return { interview, questions: createdQuestions, updatedUser };
    });

    return res.json({
      interviewId: txResult.interview.id,
      questions: txResult.questions.map(serializeQuestionForClient),
      userName: txResult.updatedUser.name,
      creditLeft: txResult.updatedUser.credits,
      role: txResult.interview.role,
      experience: txResult.interview.experienceLevel,
      mode: txResult.interview.interviewType,
    });
  } catch (error) {
    if (error instanceof InsufficientCreditsError) {
      return res.status(400).json({ message: error.message });
    }

    if (error?.code === "P2002" && req.body?.requestId) {
      const cleanRequestId = String(req.body.requestId).trim();
      const prior = await prisma.interview.findUnique({
        where: {
          userId_generationKey: { userId: req.userId, generationKey: cleanRequestId },
        },
        include: {
          questions: { orderBy: { questionOrder: "asc" }, include: { answer: true } },
        },
      });
      if (prior) {
        const user = await prisma.user.findUnique({
          where: { id: req.userId },
          select: { name: true, credits: true },
        });
        return res.json({
          interviewId: prior.id,
          questions: prior.questions.map(serializeQuestionForClient),
          userName: user?.name,
          creditLeft: user?.credits,
          role: prior.role,
          experience: prior.experienceLevel,
          mode: prior.interviewType,
        });
      }
    }

    console.error("Generate question error:", error.message);

    if (error?.status === 429) {
      return res.status(429).json({ message: "AI quota exceeded. Please try again later." });
    }
    if (error?.status === 502 || error?.status === 503 || error?.status === 504) {
      applyRetryAfter(res, error);
      return res.status(error.status).json({
        message: "AI service is currently unavailable. No credits were deducted.",
      });
    }

    return res.status(500).json({ message: "Failed to generate questions" });
  }
};

export const submitAnswer = async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { id: true, isActive: true },
    });
    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }
    if (user.isActive === false) {
      return res.status(403).json({ message: "This account has been deactivated." });
    }

    const {
      interviewId,
      questionIndex,
      answer,
      timeTaken,
      answerType: rawAnswerType,
    } = req.body || {};

    if (!interviewId || !isValidUuid(interviewId)) {
      return res.status(400).json({ message: "Invalid interview ID format." });
    }

    const interview = await prisma.interview.findUnique({
      where: { id: interviewId },
      include: {
        questions: {
          orderBy: { questionOrder: "asc" },
          include: { answer: true },
        },
      },
    });

    if (!interview) {
      return res.status(404).json({ message: "Interview not found" });
    }

    if (interview.userId !== req.userId) {
      return res.status(403).json({ message: "Unauthorized access." });
    }

    if (interview.status === "complete") {
      return res.status(409).json({ message: "This interview is already complete." });
    }

    if (
      questionIndex === undefined ||
      typeof questionIndex !== "number" ||
      !Number.isInteger(questionIndex) ||
      questionIndex < 0 ||
      questionIndex >= interview.questions.length
    ) {
      return res.status(400).json({ message: "Invalid question index." });
    }

    if (
      timeTaken !== undefined &&
      (typeof timeTaken !== "number" || !Number.isFinite(timeTaken) || timeTaken < 0)
    ) {
      return res.status(400).json({ message: "Invalid time taken." });
    }

    if (answer !== undefined && typeof answer !== "string") {
      return res.status(400).json({ message: "Answer must be a string." });
    }

    if (answer !== undefined && answer.length > 5000) {
      return res.status(400).json({ message: "Answer must be a string under 5000 characters." });
    }

    const answerType = rawAnswerType === "voice" ? "voice" : "text";
    const question = interview.questions[questionIndex];

    if (question.answer) {
      return res.status(409).json({ message: "This question has already been submitted." });
    }

    const trimmedAnswer = typeof answer === "string" ? answer.trim() : "";

    if (!trimmedAnswer) {
      await prisma.answer.create({
        data: {
          questionId: question.id,
          userId: req.userId,
          answerText: "",
          answerType,
          score: 0,
          feedback: "No answer provided",
          status: "unanswered",
        },
      });
      return res.json({ feedback: "No answer provided", score: 0, answered: false });
    }

    if (typeof timeTaken === "number" && question.timeLimit && timeTaken > question.timeLimit) {
      await prisma.$transaction(async (tx) => {
        await tx.answer.create({
          data: {
            questionId: question.id,
            userId: req.userId,
            answerText: trimmedAnswer,
            answerType,
            score: 0,
            feedback: "Time limit exceeded",
            status: "timed_out",
          },
        });
        await tx.interview.update({
          where: { id: interview.id },
          data: { answeredQuestions: { increment: 1 } },
        });
      });
      return res.json({ feedback: "Time limit exceeded", score: 0, answered: true });
    }

    const message = [
      {
        role: "system",
        content: `You are a professional interviewer evaluating a candidate's answer in a real interview.

                  Evaluate naturally and fairly, like a real person would.
                  Score the answer in these areas (integer 0 to 10):
                  - technicalAccuracy
                  - relevance
                  - completeness
                  - communication
                  - confidence

                  Rules:
                  - Be realistic and unbiased. Do not give random high scores.
                  - If the answer is weak or off-topic, score low. If strong and detailed, score high.
                  - finalScore: integer 0 to 10 representing overall answer quality.
                  - feedback: concise, natural human interview feedback (12 to 30 words). Do not repeat the question.
                  - strengths: 1 to 3 concise bullet strings.
                  - weaknesses: 1 to 3 concise bullet strings.
                  - suggestions: 1 to 3 actionable improvement bullet strings.
                  - suggestedAnswer: a concise model answer (2 to 4 sentences) showing how a strong candidate would answer.

                  Return ONLY valid JSON in this exact format:
                  {
                    "technicalAccuracy": number,
                    "relevance": number,
                    "completeness": number,
                    "communication": number,
                    "confidence": number,
                    "finalScore": number,
                    "feedback": "string",
                    "strengths": ["string"],
                    "weaknesses": ["string"],
                    "suggestions": ["string"],
                    "suggestedAnswer": "string"
                  }`,
      },
      {
        role: "user",
        content: `Role: ${interview.role} (${interview.experienceLevel}, ${interview.interviewType})\nQuestion: ${question.questionText}\nAnswer: ${trimmedAnswer}`,
      },
    ];

    const aiResponse = await askAi(message);
    let parsedResponse;
    try {
      parsedResponse = parseAiJson(aiResponse);
    } catch (parseErr) {
      console.error("AI Evaluation JSON parse error:", parseErr.message);
      return res.status(502).json({ message: "Failed to parse evaluation from AI." });
    }

    if (!parsedResponse || typeof parsedResponse !== "object" || Array.isArray(parsedResponse)) {
      return res.status(502).json({ message: "Invalid evaluation response from AI." });
    }

    const technicalAccuracy = sanitizeScore(
      parsedResponse.technicalAccuracy ?? parsedResponse.correctness,
    );
    const relevance = sanitizeScore(
      parsedResponse.relevance ?? parsedResponse.correctness ?? technicalAccuracy,
    );
    const completeness = sanitizeScore(
      parsedResponse.completeness ?? parsedResponse.correctness ?? technicalAccuracy,
    );
    const communication = sanitizeScore(parsedResponse.communication);
    const confidence = sanitizeScore(parsedResponse.confidence ?? communication);
    const score = sanitizeScore(
      parsedResponse.finalScore ??
        (technicalAccuracy + relevance + completeness + communication) / 4,
    );

    const feedback =
      toCleanText(parsedResponse.feedback, 500) || "Answer recorded and evaluated.";
    const suggestedAnswer = toCleanText(parsedResponse.suggestedAnswer, 1500);
    const strengths = toCleanList(parsedResponse.strengths, 5, 200);
    const weaknesses = toCleanList(parsedResponse.weaknesses, 5, 200);
    const suggestions = toCleanList(parsedResponse.suggestions, 5, 200);

    await prisma.$transaction(async (tx) => {
      await tx.answer.create({
        data: {
          questionId: question.id,
          userId: req.userId,
          answerText: trimmedAnswer,
          answerType,
          score,
          technicalAccuracy,
          relevance,
          completeness,
          communicationQuality: communication,
          confidence,
          feedback,
          strengths,
          weaknesses,
          suggestions,
          suggestedAnswer,
          status: "evaluated",
        },
      });
      await tx.interview.update({
        where: { id: interview.id },
        data: { answeredQuestions: { increment: 1 } },
      });
    });

    return res.status(200).json({
      feedback,
      score,
      confidence,
      technicalAccuracy,
      relevance,
      completeness,
      communication,
      strengths,
      weaknesses,
      suggestions,
      suggestedAnswer,
      answered: true,
    });
  } catch (err) {
    if (err?.code === "P2002") {
      return res.status(409).json({ message: "This question has already been submitted." });
    }
    console.error("Submit answer error:", err.message);

    if (err?.status === 429) {
      return res.status(429).json({ message: "AI quota exceeded. Please try again later." });
    }
    if (err?.status === 502 || err?.status === 503 || err?.status === 504) {
      applyRetryAfter(res, err);
      return res.status(err.status).json({ message: "Evaluation service is temporarily unavailable. Please retry." });
    }

    return res.status(500).json({ message: "Failed to submit answer" });
  }
};

export const finishInterview = async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { id: true, isActive: true },
    });
    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }
    if (user.isActive === false) {
      return res.status(403).json({ message: "This account has been deactivated." });
    }

    const { interviewId } = req.body || {};

    if (!interviewId || !isValidUuid(interviewId)) {
      return res.status(400).json({ message: "Invalid interview ID format." });
    }

    const result = await prisma.$transaction(async (tx) => {
      const interview = await tx.interview.findUnique({
        where: { id: interviewId },
        include: {
          questions: {
            orderBy: { questionOrder: "asc" },
            include: { answer: true },
          },
        },
      });

      if (!interview) {
        return { errorStatus: 404, message: "Interview not found" };
      }

      if (interview.userId !== req.userId) {
        return { errorStatus: 403, message: "Unauthorized access." };
      }

      if (interview.status === "complete") {
        return { interview };
      }

      for (const question of interview.questions) {
        if (!question.answer) {
          const fallbackAnswer = await tx.answer.create({
            data: {
              questionId: question.id,
              userId: req.userId,
              answerText: "",
              answerType: "text",
              score: 0,
              feedback: "No answer provided",
              status: "unanswered",
            },
          });
          question.answer = fallbackAnswer;
        }
      }

      const totalQuestions = interview.questions.length;
      const totalScore = interview.questions.reduce(
        (sum, q) => sum + (Number(q.answer?.score) || 0),
        0,
      );
      const averageScore = totalQuestions ? totalScore / totalQuestions : 0;
      const answeredQuestions = interview.questions.filter((q) =>
        Boolean(q.answer?.answerText && String(q.answer.answerText).trim()),
      ).length;
      const completedAt = new Date();
      const startedAtMs = new Date(interview.startedAt || interview.createdAt).getTime();
      const duration = Math.max(0, Math.round((completedAt.getTime() - startedAtMs) / 1000));

      const updatedInterview = await tx.interview.update({
        where: { id: interview.id },
        data: {
          status: "complete",
          totalScore,
          averageScore,
          answeredQuestions,
          duration,
          completedAt,
        },
        include: {
          questions: {
            orderBy: { questionOrder: "asc" },
            include: { answer: true },
          },
        },
      });

      return { interview: updatedInterview };
    });

    if (result.errorStatus) {
      return res.status(result.errorStatus).json({ message: result.message });
    }

    return res.status(200).json(buildReportPayload(result.interview));
  } catch (error) {
    console.error("Finish interview error:", error.message);
    return res.status(500).json({ message: "Failed to finish interview" });
  }
};

export const getInterviewReport = async (req, res) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(400).json({ message: "Invalid interview ID format." });
    }

    const interview = await prisma.interview.findUnique({
      where: { id: req.params.id },
      include: {
        questions: {
          orderBy: { questionOrder: "asc" },
          include: { answer: true },
        },
      },
    });

    if (!interview) {
      return res.status(404).json({ message: "Interview not found." });
    }

    if (interview.userId !== req.userId) {
      return res.status(403).json({ message: "Unauthorized access." });
    }

    const payload = buildReportPayload(
      interview,
      interview.completedAt || interview.updatedAt || interview.createdAt,
    );
    return res.json(payload);
  } catch (error) {
    console.error("Get interview report error:", error.message);
    return res.status(500).json({ message: "Failed to load interview report." });
  }
};

export const getInterviewHistory = async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));

    const [rows, total] = await Promise.all([
      prisma.interview.findMany({
        where: { userId: req.userId },
        select: {
          id: true,
          role: true,
          experienceLevel: true,
          interviewType: true,
          averageScore: true,
          status: true,
          createdAt: true,
          completedAt: true,
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.interview.count({
        where: { userId: req.userId },
      }),
    ]);

    const items = rows.map((row) => ({
      id: row.id,
      _id: row.id,
      role: row.role,
      experience: row.experienceLevel,
      mode: row.interviewType,
      finalScore: row.averageScore,
      status: row.status,
      createdAt: row.createdAt,
      completedAt: row.completedAt,
    }));

    return res.json({
      items,
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    });
  } catch (error) {
    console.error("Get interview history error:", error.message);
    return res.status(500).json({ message: "Failed to load interview history." });
  }
};

export const getInterviewDashboard = async (req, res) => {
  try {
    const [totalInterviews, completedAggregate, recentRows, user] = await Promise.all([
      prisma.interview.count({
        where: { userId: req.userId },
      }),
      prisma.interview.aggregate({
        where: { userId: req.userId, status: "complete" },
        _count: { _all: true },
        _avg: { averageScore: true },
      }),
      prisma.interview.findMany({
        where: { userId: req.userId },
        select: {
          id: true,
          role: true,
          experienceLevel: true,
          interviewType: true,
          averageScore: true,
          status: true,
          createdAt: true,
          completedAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: 5,
      }),
      prisma.user.findUnique({
        where: { id: req.userId },
        select: { credits: true },
      }),
    ]);

    const recent = recentRows.map((row) => ({
      id: row.id,
      _id: row.id,
      role: row.role,
      experience: row.experienceLevel,
      mode: row.interviewType,
      finalScore: row.averageScore,
      status: row.status,
      createdAt: row.createdAt,
      completedAt: row.completedAt,
    }));

    return res.json({
      totalInterviews,
      completedInterviews: completedAggregate._count?._all || 0,
      averageScore: Number((completedAggregate._avg?.averageScore || 0).toFixed(1)),
      credits: user?.credits ?? 0,
      recent,
    });
  } catch (error) {
    console.error("Get interview dashboard error:", error.message);
    return res.status(500).json({ message: "Failed to load interview dashboard." });
  }
};

/** Transcribes uploaded interview answer audio for browsers without live Web Speech API. */
export const transcribeAudioAnswer = async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { id: true, isActive: true },
    });
    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }
    if (user.isActive === false) {
      return res.status(403).json({ message: "This account has been deactivated." });
    }

    if (!req.file?.buffer || req.file.buffer.length === 0) {
      return res.status(400).json({ message: "Audio recording is required." });
    }

    const transcript = await transcribeAudio({
      buffer: req.file.buffer,
      mimeType: req.file.mimetype,
    });

    return res.status(200).json({ transcript });
  } catch (error) {
    console.error("Audio transcription error:", error.message);
    const status =
      error?.status === 400 ||
      error?.status === 429 ||
      error?.status === 502 ||
      error?.status === 503 ||
      error?.status === 504
        ? error.status
        : error instanceof SyntaxError
          ? 502
          : 500;
    const message =
      status === 429
        ? "AI quota exceeded. Please try again later."
        : status >= 500
          ? "Voice transcription service is unavailable. Please try again or type your answer."
          : error.message || "Failed to transcribe audio.";
    applyRetryAfter(res, error);
    return res.status(status).json({ message });
  }
};
