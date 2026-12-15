import express from "express";
import isAuth from "../middleware/isAuth.js";
import { upload, audioUpload } from "../middleware/multer.js";
import { sessionLimiter } from "../middleware/rateLimiter.js";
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
  sessionLimiter,
  upload.single("resume"),
  analyzeResume,
);
interviewRouter.post(
  "/generate-question",
  isAuth,
  sessionLimiter,
  generateQuestion,
);
interviewRouter.post("/submit-answer", isAuth, sessionLimiter, submitAnswer);
interviewRouter.post(
  "/transcribe",
  isAuth,
  sessionLimiter,
  audioUpload.single("audio"),
  transcribeAudioAnswer,
);
interviewRouter.post("/finish", isAuth, sessionLimiter, finishInterview);
interviewRouter.get("/history", isAuth, sessionLimiter, getInterviewHistory);
interviewRouter.get("/dashboard", isAuth, sessionLimiter, getInterviewDashboard);
interviewRouter.get("/:id", isAuth, sessionLimiter, getInterviewReport);

export default interviewRouter;
