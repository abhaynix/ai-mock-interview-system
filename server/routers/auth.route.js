import express from "express";
import { googleAuth, demoAuth, logOut, getSession, getMe, refreshAuth } from "../controllers/auth.controller.js";
import isAuth, { optionalAuth } from "../middleware/isAuth.js";
import { authLimiter, sessionLimiter } from "../middleware/rateLimiter.js";

const authRouter = express.Router();

authRouter.post("/google", authLimiter, googleAuth);
authRouter.post("/demo", authLimiter, demoAuth);
authRouter.post("/logout", optionalAuth, logOut);
authRouter.get("/session", optionalAuth, sessionLimiter, getSession);
authRouter.get("/me", isAuth, sessionLimiter, getMe);
authRouter.post("/refresh", sessionLimiter, refreshAuth);

export default authRouter;
