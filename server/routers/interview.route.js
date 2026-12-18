import express from "express";
import isAuth from "../middleware/isAuth.js";
import { upload, audioUpload } from "../middleware/multer.js";
import { sessionLimiter, readLimiter, aiLimiter } from "../middleware/rateLimiter.js";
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
