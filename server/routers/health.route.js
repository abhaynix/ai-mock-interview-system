import express from "express";
import { checkDatabaseHealth } from "../config/prisma.js";

const healthRouter = express.Router();

// Health check endpoint for Docker healthchecks and load balancers.
// 200 only while the database is reachable, otherwise 503 so the orchestrator
// stops routing traffic to (or restarts) an instance that cannot serve requests.
healthRouter.get("/health", async (req, res) => {
  res.set("Cache-Control", "no-store");

  const db = await checkDatabaseHealth();
  if (!db.ok) {
    return res.status(503).json({
      status: "unhealthy",
      database: "disconnected",
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    });
  }

  return res.status(200).json({
    status: "healthy",
    database: "connected",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

export default healthRouter;
