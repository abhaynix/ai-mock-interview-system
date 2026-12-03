import express from "express";
import { checkDatabaseHealth } from "../config/prisma.js";

const healthRouter = express.Router();

healthRouter.get("/health", async (req, res) => {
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
