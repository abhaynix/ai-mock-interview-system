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
import { sessionLimiter } from "../middleware/rateLimiter.js";

const userRouter = express.Router();

userRouter.get("/current-user", sessionLimiter, isAuth, getCurrentUser);
userRouter.get("/referrals", sessionLimiter, isAuth, getReferralDashboard);
userRouter.post("/referral-code", sessionLimiter, isAuth, generateOrGetReferralCode);
userRouter.post("/activity", sessionLimiter, isAuth, recordUserActivity);
userRouter.post(
  "/profile/resume",
  sessionLimiter,
  isAuth,
  upload.single("resume"),
  uploadProfileResume,
);
userRouter.put("/profile", sessionLimiter, isAuth, updateUserProfile);
userRouter.delete("/account", sessionLimiter, isAuth, deleteCurrentUserAccount);

export default userRouter;
