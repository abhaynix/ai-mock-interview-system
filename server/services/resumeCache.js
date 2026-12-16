import crypto from "crypto";
import logger from "../config/logger.js";
import { getRedisClient } from "../config/redis.js";

export const RESUME_CACHE_TTL_SECONDS = 24 * 60 * 60;

const sha256 = (text) => crypto.createHash("sha256").update(text).digest("hex");

export const resumeCacheKey = (resumeText, variant = "") =>
  `resume:v1:${variant ? `${variant}:` : ""}${sha256(resumeText)}`;

const getReadyClient = () => {
  const client = getRedisClient();
  return client?.isReady ? client : null;
};

const isPlainObject = (value) => value && typeof value === "object" && !Array.isArray(value);

export const getCachedResumeExtraction = async (resumeText, variant = "") => {
  const client = getReadyClient();
  if (!client || !resumeText) return null;

  try {
    const raw = await client.get(resumeCacheKey(resumeText, variant));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return isPlainObject(parsed) ? parsed : null;
  } catch (error) {
    logger.warn({ err: error?.message }, "resume cache read failed; calling AI");
    return null;
  }
};

export const cacheResumeExtraction = async (resumeText, extraction, variant = "") => {
  const client = getReadyClient();
  if (!client || !resumeText || !isPlainObject(extraction)) return;

  try {
    await client.set(resumeCacheKey(resumeText, variant), JSON.stringify(extraction), {
      EX: RESUME_CACHE_TTL_SECONDS,
    });
  } catch (error) {
    logger.warn({ err: error?.message }, "resume cache write failed");
  }
};
