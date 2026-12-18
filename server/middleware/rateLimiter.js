import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import { createStoreOptions } from "../config/redis.js";

const AUTH_WINDOW_MS = 15 * 60 * 1000;

// Credential / sign-in POSTs only (/auth/google, /auth/demo). Passive calls
// such as /auth/session, /auth/me and /auth/refresh must not use this: the app
// calls them on every page load, so they would lock real users out.
// Successful sign-ins are not counted, so only failed attempts burn the budget.
export const authLimiter = rateLimit({
  windowMs: AUTH_WINDOW_MS,
  limit: 20, // failed attempts per IP per window
  skipSuccessfulRequests: true,
  // Local development: never lock yourself out while testing
  skip: () => process.env.NODE_ENV === "development",
  handler: (req, res, _next, options) => {
    const resetTime = req.rateLimit?.resetTime;
    const retryAfterSeconds = resetTime
      ? Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000))
      : Math.ceil(AUTH_WINDOW_MS / 1000);
    res.setHeader("Retry-After", String(retryAfterSeconds));
    res.status(options.statusCode).json({
      message: "Too many failed sign-in attempts. Please try again in a few minutes.",
      retryAfterSeconds,
    });
  },
  standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
  legacyHeaders: false, // Disable the `X-RateLimit-*` headers
  ...createStoreOptions("rl:auth:"),
});

// Per user once isAuth has run, so people behind one campus or office IP do not
// share a budget. Unauthenticated routes fall back to the IP.
export const sessionKey = (req) =>
  req.userId ? `user:${req.userId}` : ipKeyGenerator(req.ip);

export const sessionLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 30, // 30 requests per `window` per user (or IP)
  keyGenerator: sessionKey,
  message: {
    message: "Too many requests, please try again later",
  },
  standardHeaders: true,
  legacyHeaders: false,
  ...createStoreOptions("rl:session:"),
});
