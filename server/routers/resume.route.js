import express from "express";
import isAuth from "../middleware/isAuth.js";
import { upload } from "../middleware/multer.js";
import { aiLimiter } from "../middleware/rateLimiter.js";
import { analyzeResume } from "../controllers/interview.controller.js";

const resumeRouter = express.Router();

resumeRouter.post(
  "/analyze",
  aiLimiter,
  isAuth,
  upload.single("resume"),
  analyzeResume,
);

export default resumeRouter;