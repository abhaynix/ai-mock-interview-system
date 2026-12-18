import express from "express";
import { rateLimit } from "express-rate-limit";
import isAuth from "../middleware/isAuth.js";
import { upload, audioUpload } from "../middleware/multer.js";
import {
  sessionLimiter,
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

// Rate limiters are built here, in the route chains' own module, from the shared
// options in middleware/rateLimiter.js. Each has the same window, limit, key and
// Valkey prefix as before, so counters are still shared with the other routers.
const aiLimiter = rateLimit(aiLimiterOptions);
const readLimiter = rateLimit(readLimiterOptions);

const interviewRouter = express.Router();

interviewRouter.post(
  "/resume",
  isAuth,
  aiLimiter,
  upload.single("resume"),
  analyzeResume,
);
interviewRouter.post(
  "/generate-question",
  isAuth,
  aiLimiter,
  generateQuestion,
);
interviewRouter.post("/submit-answer", isAuth, aiLimiter, submitAnswer);
interviewRouter.post(
  "/transcribe",
  aiLimiter,
  isAuth,
  audioUpload.single("audio"),
  transcribeAudioAnswer,
);
interviewRouter.post("/finish", isAuth, sessionLimiter, finishInterview);
interviewRouter.get("/history", isAuth, readLimiter, getInterviewHistory);
interviewRouter.get("/dashboard", isAuth, readLimiter, getInterviewDashboard);
interviewRouter.get("/:id", isAuth, readLimiter, getInterviewReport);

export default interviewRouter;
