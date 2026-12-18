import express from "express";
import { googleAuth, demoAuth, logOut, getSession, getMe, refreshAuth } from "../controllers/auth.controller.js";
import isAuth, { optionalAuth } from "../middleware/isAuth.js";
import { authLimiter, readLimiter } from "../middleware/rateLimiter.js";

const authRouter = express.Router();

authRouter.post("/google", authLimiter, googleAuth);
authRouter.post("/demo", authLimiter, demoAuth);
authRouter.post("/logout", readLimiter, optionalAuth, logOut);
authRouter.get("/session", readLimiter, optionalAuth, getSession);
authRouter.get("/me", readLimiter, isAuth, getMe);
authRouter.post("/refresh", readLimiter, refreshAuth);

export default authRouter;
