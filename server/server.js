import "./config/loadEnv.js";

import { connectDB, disconnectDB } from "./config/prisma.js";
import logger from "./config/logger.js";
import { closeRedis } from "./config/redis.js";
import { createShutdownHandler } from "./config/shutdown.js";
import { createApp } from "./app.js";

const PORT = Number(process.env.PORT) || 3000;

let server = null;

const shutdown = createShutdownHandler({
  getServer: () => server,
  closeDb: async () => {
    await disconnectDB();
    await closeRedis();
    // Last, so spans from the closing steps are flushed too
    await globalThis.__otelShutdown?.();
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
  logger.fatal({ err: error }, "uncaught exception");
  process.exit(1);
});

const start = async () => {
  try {
    await connectDB();

    server = createApp().listen(PORT, "0.0.0.0", () => {
      logger.info({ port: PORT, env: process.env.NODE_ENV || "development" }, "server listening");
    });

    server.keepAliveTimeout = 65_000;
    server.headersTimeout = 66_000;
  } catch (error) {
    logger.fatal({ err: error }, "failed to start server");
    process.exit(1);
  }
};

start();
