// Shared Redis-compatible state for rate limits, presence and caching. Without
// REDIS_URL these features use process memory and are suitable only for one API
// instance; multi-replica deployments should configure a shared Redis/Valkey.
import { createClient } from "redis";
import { RedisStore } from "rate-limit-redis";
import logger from "./logger.js";

const CONNECT_TIMEOUT_MS = 3000;

let client = null;
let initialConnectPromise = null;

const getClient = () => {
  if (!client) {
    // Fail commands at once while disconnected instead of holding requests
    client = createClient({
      url: process.env.REDIS_URL,
      disableOfflineQueue: true,
      socket: { connectTimeout: CONNECT_TIMEOUT_MS },
    });
    client.on("error", (error) => logger.warn({ err: error.message }, "Redis error"));

    let timer;
    const connectAttempt = client.connect().catch((error) => {
      logger.error({ err: error.message }, "Redis connect failed");
    });
    const timeout = new Promise((resolve) => {
      timer = setTimeout(resolve, CONNECT_TIMEOUT_MS);
      timer.unref?.();
    });

    // Wait briefly on initial startup so rate-limit-redis SCRIPT LOAD calls do
    // not race ahead of the handshake, while runtime outages still fail fast.
    initialConnectPromise = Promise.race([connectAttempt, timeout]).finally(() => {
      clearTimeout(timer);
      initialConnectPromise = null;
    });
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
    store: new RedisStore({
      prefix,
      sendCommand: async (...args) => {
        if (!redis.isReady && initialConnectPromise) {
          await initialConnectPromise;
        }
        return redis.sendCommand(args);
      },
    }),
    // A Redis outage must not take the API down: requests pass unlimited
    passOnStoreError: true,
  };
};

export const closeRedis = async () => {
  initialConnectPromise = null;
  if (client?.isOpen) client.destroy();
};
