// Shared Redis-compatible state for rate limits, presence and caching. Without
// REDIS_URL these features use process memory and are suitable only for one API
// instance; multi-replica deployments should configure a shared Redis/Valkey.
import { createClient } from "redis";
import { RedisStore } from "rate-limit-redis";
import logger from "./logger.js";

let client = null;

const getClient = () => {
  if (!client) {
    // Fail commands at once while disconnected instead of holding requests
    client = createClient({ url: process.env.REDIS_URL, disableOfflineQueue: true });
    client.on("error", (error) => logger.warn({ err: error.message }, "Redis error"));
    client.connect().catch((error) => logger.error({ err: error.message }, "Redis connect failed"));
  }
  return client;
};

export const getRedisClient = () => {
  if (!process.env.REDIS_URL) return null;
  return getClient();
};

export const createStoreOptions = (prefix) => {
  if (!process.env.REDIS_URL) return {};

  const redis = getClient();
  return {
    store: new RedisStore({ prefix, sendCommand: (...args) => redis.sendCommand(args) }),
    // A Redis outage must not take the API down: requests pass unlimited
    passOnStoreError: true,
  };
};

export const closeRedis = async () => {
  if (client?.isOpen) client.destroy();
};
