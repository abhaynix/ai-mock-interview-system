import express from "express";
import { rateLimit } from "express-rate-limit";
import isAuth from "../middleware/isAuth.js";
import { upload, audioUpload } from "../middleware/multer.js";
import {
  sessionLimiterOptions,
  readLimiterOptions,
  aiLimiterOptions,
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

// Each rate limiter is created inline in its route chain. Static analysis
// (CodeQL js/missing-rate-limiting) recognises rateLimit(...) calls there, but not
// a limiter stored in a variable. Budgets are unchanged: AI endpoints 20/min,
// reads 120/min, finish 30/min, per user. With Redis (production) all routes with
// the same budget share one counter per user; without Redis each route keeps its
// own in-memory counter, which only matters for local development.
const interviewRouter = express.Router();

interviewRouter.post(
  "/resume",
  isAuth,
  rateLimit(aiLimiterOptions()),
  upload.single("resume"),
  analyzeResume,
);
interviewRouter.post(
  "/generate-question",
  isAuth,
  rateLimit(aiLimiterOptions()),
  generateQuestion,
);
interviewRouter.post(
  "/submit-answer",
  isAuth,
  rateLimit(aiLimiterOptions()),
  submitAnswer,
);
interviewRouter.post(
  "/transcribe",
  rateLimit(aiLimiterOptions()),
  isAuth,
  audioUpload.single("audio"),
  transcribeAudioAnswer,
);
interviewRouter.post(
  "/finish",
  isAuth,
  rateLimit(sessionLimiterOptions()),
  finishInterview,
);
interviewRouter.get(
  "/history",
  isAuth,
  rateLimit(readLimiterOptions()),
  getInterviewHistory,
);
interviewRouter.get(
  "/dashboard",
  isAuth,
  rateLimit(readLimiterOptions()),
  getInterviewDashboard,
);
interviewRouter.get(
  "/:id",
  isAuth,
  rateLimit(readLimiterOptions()),
  getInterviewReport,
);

export default interviewRouter;
