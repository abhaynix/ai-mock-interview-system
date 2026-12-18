import express from "express";
import {
  getCurrentUser,
  generateOrGetReferralCode,
  getReferralDashboard,
  uploadProfileResume,
  updateUserProfile,
  recordUserActivity,
  deleteCurrentUserAccount,
} from "../controllers/user.controller.js";
import isAuth from "../middleware/isAuth.js";
import { upload } from "../middleware/multer.js";
import { sessionLimiter, readLimiter, aiLimiter } from "../middleware/rateLimiter.js";

const userRouter = express.Router();

userRouter.get("/current-user", readLimiter, isAuth, getCurrentUser);
userRouter.get("/referrals", readLimiter, isAuth, getReferralDashboard);
userRouter.post("/referral-code", sessionLimiter, isAuth, generateOrGetReferralCode);
userRouter.post("/activity", readLimiter, isAuth, recordUserActivity);
userRouter.post(
  "/profile/resume",
  aiLimiter,
  isAuth,
  upload.single("resume"),
  uploadProfileResume,
);
userRouter.put("/profile", sessionLimiter, isAuth, updateUserProfile);
userRouter.delete("/account", sessionLimiter, isAuth, deleteCurrentUserAccount);

export default userRouter;
