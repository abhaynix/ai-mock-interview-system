// MUST stay the first import: loads .env and validates it before any module
// that reads those values (Firebase Admin, JWT, AI client) is evaluated.
import "./config/loadEnv.js";

import mongoose from "mongoose";
import connectDB from "./config/connectDB.js";
import logger from "./config/logger.js";
import { closeRedis } from "./config/redis.js";
import { createShutdownHandler } from "./config/shutdown.js";
import { createApp } from "./app.js";

const PORT = Number(process.env.PORT) || 8000;

let server = null;

const shutdown = createShutdownHandler({
  getServer: () => server,
  closeDb: async () => {
    await mongoose.connection.close();
    await closeRedis();
  },
  logger,
  timeoutMs: Number(process.env.SHUTDOWN_TIMEOUT_MS) || 10000,
});

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

process.on("unhandledRejection", (reason) => {
  logger.error({ err: reason }, "unhandled promise rejection");
});

process.on("uncaughtException", (error) => {
  // State is unknown after an uncaught exception: log it and exit so the
  // orchestrator restarts a clean process.
  logger.fatal({ err: error }, "uncaught exception");
  process.exit(1);
});

const start = async () => {
  try {
    await connectDB();

    server = createApp().listen(PORT, () => {
      logger.info({ port: PORT, env: process.env.NODE_ENV || "development" }, "server listening");
    });

    // Stay above the idle timeout of common load balancers (e.g. AWS ALB's 60s)
    // so they never reuse a connection the server is about to close.
    server.keepAliveTimeout = 65_000;
    server.headersTimeout = 66_000;
  } catch (error) {
    logger.fatal({ err: error }, "failed to start server");
    process.exit(1);
  }
};

start();
