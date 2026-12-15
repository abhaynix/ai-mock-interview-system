import express from "express";
import {
  getCurrentUser,
  generateOrGetReferralCode,
  getReferralDashboard,
} from "../controllers/user.controller.js";
import isAuth from "../middleware/isAuth.js";
import { sessionLimiter } from "../middleware/rateLimiter.js";

const userRouter = express.Router();

userRouter.get("/current-user", sessionLimiter, isAuth, getCurrentUser);
userRouter.get("/referrals", sessionLimiter, isAuth, getReferralDashboard);
userRouter.post("/referral-code", sessionLimiter, isAuth, generateOrGetReferralCode);

export default userRouter;
