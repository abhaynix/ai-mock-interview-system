import express from "express";
import { getCurrentUser, generateOrGetReferralCode } from "../controllers/user.controller.js";
import isAuth from "../middleware/isAuth.js";
import { sessionLimiter } from "../middleware/rateLimiter.js";

const userRouter = express.Router();

userRouter.get("/current-user", sessionLimiter, isAuth, getCurrentUser);
userRouter.post("/referral-code", sessionLimiter, isAuth, generateOrGetReferralCode);

export default userRouter;
