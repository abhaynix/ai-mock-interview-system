import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import express from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import cors from "cors";
import csurf from "csurf";
import pinoHttp from "pino-http";
import logger from "./config/logger.js";
import { createCorsOptions } from "./config/cors.js";
import authRouter from "./routers/auth.route.js";
import userRouter from "./routers/user.route.js";
import interviewRouter from "./routers/interview.route.js";
import resumeRouter from "./routers/resume.route.js";
import healthRouter from "./routers/health.route.js";
import paymentRouter from "./routers/payment.route.js";
import adminRouter from "./routers/admin.route.js";
import { handleRazorpayWebhook } from "./controllers/payment.controller.js";
import { getCsrfCookieOptions } from "./middleware/csrf.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const clientDistDir = path.resolve(__dirname, "../client/dist");

const REQUEST_ID_PATTERN = /^[\w.-]{8,64}$/;

// Built by a factory (rather than at import time) so tests can create an app
// with their own environment, and server.js owns boot and shutdown.
export function createApp({ appLogger = logger, ensureDb } = {}) {
  const app = express();

  // Number of reverse proxies in front of Node (Caddy = 1; Cloudflare + Caddy = 2).
  // Too low and every user shares the proxy's IP, so they share one rate-limit bucket.
  const proxyHops = Number.parseInt(process.env.TRUST_PROXY_HOPS ?? "", 10);
  app.set("trust proxy", Number.isInteger(proxyHops) && proxyHops >= 0 ? proxyHops : 1);
  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
    })
  );

  // Structured request logging. Every request gets an ID (a well-formed
  // incoming X-Request-Id is reused so traces span the proxy and the API) that
  // is echoed back in the response and attached to every log line via req.log.
  app.use(
    pinoHttp({
      logger: appLogger,
      genReqId: (req, res) => {
        const incoming = req.headers["x-request-id"];
        const id =
          typeof incoming === "string" && REQUEST_ID_PATTERN.test(incoming)
            ? incoming
            : crypto.randomUUID();
        res.setHeader("X-Request-Id", id);
        return id;
      },
      // Probes hit /api/health every few seconds; keep them out of the logs
      autoLogging: { ignore: (req) => req.url === "/api/health" },
      customLogLevel: (req, res, error) => {
        if (error || res.statusCode >= 500) return "error";
        if (res.statusCode >= 400) return "warn";
        return "info";
      },
      customProps: (req) => (req.userId ? { userId: String(req.userId) } : {}),
      serializers: {
        // Only what is useful for debugging. No body, and no query string
        // (query strings can carry tokens); headers are redacted by the logger.
        req: (req) => ({
          id: req.id,
          method: req.method,
          url: String(req.url).split("?")[0],
          remoteAddress: req.remoteAddress,
        }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    })
  );

  app.use(cors(createCorsOptions(process.env.CLIENT_URL)));

  if (typeof ensureDb === "function") {
    app.use((req, res, next) => {
      Promise.resolve(ensureDb())
        .then(() => next())
        .catch(next);
    });
  }

  // Raw body webhook must be registered BEFORE express.json() so HMAC verification
  // runs over the exact bytes signed by Razorpay.
  app.post(
    ["/api/payments/webhook", "/api/payment/webhook"],
    express.raw({ type: "application/json", limit: "256kb" }),
    handleRazorpayWebhook,
  );

  const csrfProtection = csurf({ cookie: getCsrfCookieOptions() });

  app.use(express.json({ limit: "256kb" }));
  app.use(cookieParser());
  app.use(csrfProtection);

  app.get("/api/csrf-token", (req, res) => {
    res.status(200).json({ csrfToken: req.csrfToken() });
  });

  app.use("/api/auth", authRouter);
  app.use("/api/user", userRouter);
  app.use("/api/interview", interviewRouter);
  app.use("/api/resume", resumeRouter);
  app.use("/api/payment", paymentRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api", healthRouter);

  // Serve built React frontend on the same origin for standalone Node/Docker runs.
  // On Vercel Services, the `client` service serves static assets independently.
  const indexHtmlPath = path.join(clientDistDir, "index.html");
  if (!process.env.VERCEL && fs.existsSync(indexHtmlPath)) {
    app.use(express.static(clientDistDir));
    app.get(/^\/(?!api(?:\/|$)).*/, (_req, res) => {
      res.sendFile(indexHtmlPath);
    });
  }

  // Unknown route: JSON, like every other response from this API
  app.use((req, res) => {
    res.status(404).json({ message: "Route not found." });
  });

  // Express identifies error handlers by their four arguments, so `next` must stay
  app.use((err, req, res, next) => {
    if (err.code === "EBADCSRFTOKEN") {
      return res.status(403).json({ message: "Invalid CSRF token." });
    }
    if (err.message === "Only PDF files are allowed" || err.message === "Only audio files are allowed") {
      return res.status(400).json({ message: err.message });
    }
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({ message: "File exceeds the 5MB size limit." });
    }
    if (err.name === "MulterError") {
      return res.status(400).json({ message: "Invalid file upload." });
    }
    if (err.type === "entity.parse.failed") {
      return res.status(400).json({ message: "Request body is not valid JSON." });
    }
    if (err.type === "entity.too.large") {
      return res.status(413).json({ message: "Request body is too large." });
    }
    if (err.message === "Not allowed by CORS") {
      return res.status(403).json({ message: "Origin not allowed by CORS." });
    }

    (req.log || appLogger).error({ err }, "unhandled error");
    return res.status(500).json({ message: "Internal server error." });
  });

  return app;
}

export default createApp;
