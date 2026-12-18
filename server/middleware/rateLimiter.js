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

// Each budget is a function that returns fresh options. Every rateLimit() call
// gets its own store, because express-rate-limit refuses one store object shared
// by two limiters (ERR_ERL_STORE_REUSE). With Redis, separate stores that use the
// same prefix still count against one shared Valkey budget per user.
//
// Route files call these inline in the route chain, e.g.
//   router.get("/x", isAuth, rateLimit(readLimiterOptions()), handler)
// which is where static analysis (CodeQL js/missing-rate-limiting) looks for them.

// Account, payment and admin actions that change data but do not call an AI
// provider: 30 requests per minute per user (or IP).
export const sessionLimiterOptions = () => ({
  windowMs: 60 * 1000,
  limit: 30,
  keyGenerator: sessionKey,
  message: { message: "Too many requests, please try again later" },
  standardHeaders: true,
  legacyHeaders: false,
  ...createStoreOptions("rl:session:"),
});
export const sessionLimiter = rateLimit(sessionLimiterOptions());

// Light, cheap reads and passive calls the app makes while browsing (session
// check, current user, history, dashboard, report, payment packs, presence).
export const readLimiterOptions = () => ({
  windowMs: 60 * 1000,
  limit: 120,
  keyGenerator: sessionKey,
  message: { message: "Too many requests, please try again later" },
  standardHeaders: true,
  legacyHeaders: false,
  ...createStoreOptions("rl:read:"),
});
export const readLimiter = rateLimit(readLimiterOptions());

// Endpoints that call an AI provider (resume analysis, question generation,
// answer scoring, transcription). They are slow and cost provider quota, so the
// budget is lower and separate from everything else.
export const aiLimiterOptions = () => ({
  windowMs: 60 * 1000,
  limit: 20,
  keyGenerator: sessionKey,
  message: { message: "Too many AI requests, please slow down and try again shortly" },
  standardHeaders: true,
  legacyHeaders: false,
  ...createStoreOptions("rl:ai:"),
});
export const aiLimiter = rateLimit(aiLimiterOptions());
