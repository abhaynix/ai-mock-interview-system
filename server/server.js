import express from "express";
import dotenv from "dotenv";
import helmet from "helmet";
import path from "path";
import { fileURLToPath } from "url";
import { connectDB, disconnectDB } from "./config/prisma.js";
import cookieParser from "cookie-parser";
import cors from "cors";
import authRouter from "./routers/auth.route.js";
import userRouter from "./routers/user.route.js";
import interviewRouter from "./routers/interview.route.js";
import resumeRouter from "./routers/resume.route.js";
import healthRouter from "./routers/health.route.js";

dotenv.config();

const app = express();

app.set("trust proxy", 1);
app.use(
  helmet({
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
  }),
);

const allowedOrigins = (process.env.CLIENT_URL || "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim().replace(/\/+$/, ""))
  .filter(Boolean);

const corsOptions = {
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    const normalized = origin.replace(/\/+$/, "");
    if (allowedOrigins.includes(normalized)) {
      return callback(null, true);
    }
    return callback(new Error("Not allowed by CORS"));
  },
  credentials: true,
};

app.use(cors(corsOptions));
app.use(express.json({ limit: "256kb" }));
app.use(cookieParser());

app.use("/api/auth", authRouter);
app.use("/api/user", userRouter);
app.use("/api/interview", interviewRouter);
app.use("/api/resume", resumeRouter);
app.use("/api", healthRouter);

app.use((err, req, res, next) => {
  if (err.message === "Only PDF files are allowed") {
    return res.status(400).json({ message: err.message });
  }
  if (err.code === "LIMIT_FILE_SIZE") {
    return res.status(400).json({ message: "File exceeds the 5MB size limit." });
  }
  if (err.type === "entity.too.large") {
    return res.status(413).json({ message: "Request payload exceeds the size limit." });
  }
  if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
    return res.status(400).json({ message: "Invalid JSON payload." });
  }
  if (err.message === "Not allowed by CORS") {
    return res.status(403).json({ message: "Origin not allowed by CORS." });
  }
  console.error("Unhandled error:", err.stack || err.message);
  return res.status(500).json({ message: "Internal server error." });
});

const PORT = process.env.PORT || 8000;

export const start = async () => {
  if (!process.env.DATABASE_URL) {
    console.error("Failed to start server: DATABASE_URL environment variable is required.");
    process.exit(1);
  }
  if (!process.env.JWT_ACCESS_SECRET && !process.env.JWT_SECRET) {
    console.error("Failed to start server: JWT_ACCESS_SECRET (or JWT_SECRET) is required.");
    process.exit(1);
  }
  try {
    await connectDB();

    const server = app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });

    const shutdown = async (signal) => {
      console.log(`Received ${signal}, shutting down gracefully...`);
      server.close(async () => {
        await disconnectDB();
        process.exit(0);
      });
    };

    process.once("SIGINT", () => shutdown("SIGINT"));
    process.once("SIGTERM", () => shutdown("SIGTERM"));

    return server;
  } catch (error) {
    console.error("Failed to start server:", error.message);
    process.exit(1);
  }
};

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  start();
}

export default app;
