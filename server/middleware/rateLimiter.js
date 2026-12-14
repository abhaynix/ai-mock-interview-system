import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import { createStoreOptions } from "../config/redis.js";

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20, // Limit each IP to 20 requests per `window`
  message: {
    message: "Too many authentication attempts, please try again after 15 minutes",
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
