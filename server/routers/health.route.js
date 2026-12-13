import express from "express";
import mongoose from "mongoose";

const healthRouter = express.Router();

// 1 === "connected" in Mongoose's readyState
const MONGOOSE_CONNECTED = 1;

// Health check endpoint for Docker healthchecks and load balancers.
// 200 only while the database is reachable, otherwise 503 so the orchestrator
// stops routing traffic to (or restarts) an instance that cannot serve requests.
healthRouter.get("/health", (req, res) => {
  const dbConnected = mongoose.connection.readyState === MONGOOSE_CONNECTED;

  res.set("Cache-Control", "no-store");

  if (!dbConnected) {
    return res.status(503).json({
      status: "unhealthy",
      database: "disconnected",
      timestamp: new Date().toISOString(),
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
