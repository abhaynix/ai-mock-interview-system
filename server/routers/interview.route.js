import express from "express";
import isAuth from "../middleware/isAuth.js";
import { upload, audioUpload } from "../middleware/multer.js";
import {
  sessionLimiter,
  readLimiter,
  aiLimiter,
} from "../middleware/rateLimiter.js";
import {
  analyzeResume,
  generateQuestion,
  submitAnswer,
  finishInterview,
  getInterviewReport,
  getInterviewHistory,
  getInterviewDashboard,
  transcribeAudioAnswer,
} from "../controllers/interview.controller.js";

// Rate limiters run before isAuth so unauthenticated floods are blocked before
// JWT verification (and to satisfy CodeQL js/missing-rate-limiting). Signed-in
// users still get per-user budgets because sessionKey inspects the access cookie.
const interviewRouter = express.Router();

interviewRouter.post(
  "/resume",
  aiLimiter,
  isAuth,
  upload.single("resume"),
  analyzeResume,
);
interviewRouter.post(
  "/generate-question",
  aiLimiter,
  isAuth,
  generateQuestion,
);
interviewRouter.post("/submit-answer", aiLimiter, isAuth, submitAnswer);
interviewRouter.post(
  "/transcribe",
  aiLimiter,
  isAuth,
  audioUpload.single("audio"),
  transcribeAudioAnswer,
);
interviewRouter.post("/finish", sessionLimiter, isAuth, finishInterview);
interviewRouter.get("/history", readLimiter, isAuth, getInterviewHistory);
interviewRouter.get("/dashboard", readLimiter, isAuth, getInterviewDashboard);
interviewRouter.get("/:id", readLimiter, isAuth, getInterviewReport);

export default interviewRouter;
