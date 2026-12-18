import express from "express";
import { checkDatabaseHealth } from "../config/prisma.js";

const healthRouter = express.Router();

// Probes (K3s readiness/startup) and traffic bursts hit this endpoint often.
// The database result is cached for a few seconds and shared by concurrent
// requests, so it costs at most one `SELECT 1` per replica per window.
export const HEALTH_CACHE_TTL_MS = 5000;

let cached = null; // { ok, expiresAt }
let inFlight = null; // shared promise while a check is running

/** Clears the cached result (used by tests). */
export const resetHealthCache = () => {
  cached = null;
  inFlight = null;
};

const getDatabaseHealth = () => {
  if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.ok);

  if (!inFlight) {
    const run = checkDatabaseHealth()
      .then((result) => Boolean(result?.ok))
      .catch(() => false)
      .then((ok) => {
        cached = { ok, expiresAt: Date.now() + HEALTH_CACHE_TTL_MS };
        return ok;
      })
      .finally(() => {
        if (inFlight === run) inFlight = null;
      });
    inFlight = run;
  }
  return inFlight;
};

// Health check endpoint for Docker healthchecks and load balancers.
// 200 only while the database is reachable, otherwise 503 so the orchestrator
// stops routing traffic to (or restarts) an instance that cannot serve requests.
healthRouter.get("/health", async (req, res) => {
  res.set("Cache-Control", "no-store");

  const dbOk = await getDatabaseHealth();
  if (!dbOk) {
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
