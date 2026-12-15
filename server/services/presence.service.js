import { getRedisClient } from "../config/redis.js";
import logger from "../config/logger.js";

export const VALID_ACTIVITY_STATES = [
  "in_interview",
  "setting_up",
  "editing_profile",
  "viewing_report",
  "browsing",
  "idle",
];

const VALID_STATE_SET = new Set(VALID_ACTIVITY_STATES);

export const ONLINE_WINDOW_MS = 60 * 1000;
export const STALE_IDLE_WINDOW_MS = 120 * 1000;
export const LAST_ACTIVE_THROTTLE_MS = 60 * 1000;

const REDIS_KEY_PREFIX = "presence:user:";
const REDIS_INDEX_KEY = "presence:users";
const REDIS_TTL_SECONDS = 120;

const presenceStore = new Map();
const lastPersistedStore = new Map();

export function isValidActivityState(state) {
  return typeof state === "string" && VALID_STATE_SET.has(state);
}

export function sanitizeActivityPath(rawPath) {
  if (typeof rawPath !== "string") return "/";
  const cleaned = rawPath.replace(/[\r\n\t\0]/g, "").trim().slice(0, 200);
  if (!cleaned) return "/";
  return cleaned.startsWith("/") ? cleaned : `/${cleaned}`;
}

export function classifyPresenceEntry(entry, now = Date.now()) {
  if (!entry || typeof entry.updatedAt !== "number") return null;
  const ageMs = now - entry.updatedAt;
  if (ageMs > STALE_IDLE_WINDOW_MS) return null;

  const isWithinOnlineWindow = ageMs <= ONLINE_WINDOW_MS;
  const effectiveState = !isWithinOnlineWindow || entry.state === "idle" ? "idle" : entry.state;
  const status = isWithinOnlineWindow && entry.state !== "idle" ? "online" : "idle";

  return {
    userId: entry.userId,
    state: effectiveState,
    rawState: entry.state,
    path: entry.path || "/",
    updatedAt: entry.updatedAt,
    updatedAtIso: new Date(entry.updatedAt).toISOString(),
    status,
    isOnline: isWithinOnlineWindow,
  };
}

function pruneLocalStore(now = Date.now()) {
  for (const [userId, entry] of presenceStore.entries()) {
    if (!entry || now - entry.updatedAt > STALE_IDLE_WINDOW_MS) {
      presenceStore.delete(userId);
    }
  }
  for (const [userId, ts] of lastPersistedStore.entries()) {
    if (now - ts > LAST_ACTIVE_THROTTLE_MS * 10) {
      lastPersistedStore.delete(userId);
    }
  }
}

export async function recordActivity(userId, { state, path = "/", now = Date.now() }) {
  if (!userId || !isValidActivityState(state)) {
    throw new Error("Invalid presence activity payload.");
  }

  const safePath = sanitizeActivityPath(path);
  const entry = {
    userId: String(userId),
    state,
    path: safePath,
    updatedAt: now,
  };

  presenceStore.set(entry.userId, entry);

  const redis = getRedisClient();
  if (redis?.isOpen) {
    try {
      const serialized = JSON.stringify(entry);
      await Promise.all([
        redis.set(`${REDIS_KEY_PREFIX}${entry.userId}`, serialized, { EX: REDIS_TTL_SECONDS }),
        redis.zAdd(REDIS_INDEX_KEY, { score: now, value: entry.userId }),
      ]);
    } catch (err) {
      logger.warn({ err: err?.message }, "presence redis write failed; using memory fallback");
    }
  }

  const prevPersisted = lastPersistedStore.get(entry.userId) ?? 0;
  const shouldPersistLastActive = now - prevPersisted >= LAST_ACTIVE_THROTTLE_MS;
  if (shouldPersistLastActive) {
    lastPersistedStore.set(entry.userId, now);
  }

  return {
    entry: classifyPresenceEntry(entry, now),
    shouldPersistLastActive,
  };
}

export async function clearPresence(userId) {
  if (!userId) return;
  const id = String(userId);
  presenceStore.delete(id);
  lastPersistedStore.delete(id);

  const redis = getRedisClient();
  if (redis?.isOpen) {
    try {
      await Promise.all([
        redis.del(`${REDIS_KEY_PREFIX}${id}`),
        redis.zRem(REDIS_INDEX_KEY, id),
      ]);
    } catch (err) {
      logger.warn({ err: err?.message }, "presence redis delete failed");
    }
  }
}

async function readAllRawEntries(now = Date.now()) {
  pruneLocalStore(now);
  const merged = new Map(presenceStore);

  const redis = getRedisClient();
  if (redis?.isOpen) {
    try {
      const minScore = now - STALE_IDLE_WINDOW_MS;
      await redis.zRemRangeByScore(REDIS_INDEX_KEY, "-inf", minScore - 1);
      const userIds = await redis.zRangeByScore(REDIS_INDEX_KEY, minScore, "+inf");
      if (userIds.length > 0) {
        const keys = userIds.map((id) => `${REDIS_KEY_PREFIX}${id}`);
        const values = await redis.mGet(keys);
        for (const raw of values) {
          if (!raw) continue;
          try {
            const parsed = JSON.parse(raw);
            if (!parsed?.userId) continue;
            const existing = merged.get(parsed.userId);
            if (!existing || parsed.updatedAt > existing.updatedAt) {
              merged.set(parsed.userId, parsed);
            }
          } catch {
            // Ignore malformed entry
          }
        }
      }
    } catch (err) {
      logger.warn({ err: err?.message }, "presence redis read failed; using memory fallback");
    }
  }

  return merged;
}

export async function getPresenceSnapshot(now = Date.now()) {
  const rawEntries = await readAllRawEntries(now);
  const counts = {
    in_interview: 0,
    setting_up: 0,
    editing_profile: 0,
    viewing_report: 0,
    browsing: 0,
    idle: 0,
  };

  const entriesByUserId = new Map();
  const activeList = [];
  const onlineUserIds = new Set();
  let activeNow = 0;

  for (const raw of rawEntries.values()) {
    const classified = classifyPresenceEntry(raw, now);
    if (!classified) continue;

    entriesByUserId.set(classified.userId, classified);
    activeList.push(classified);

    if (classified.state in counts) {
      counts[classified.state] += 1;
    }

    if (classified.isOnline) {
      activeNow += 1;
      onlineUserIds.add(classified.userId);
    }
  }

  activeList.sort((a, b) => b.updatedAt - a.updatedAt);

  return {
    activeNow,
    onlineUserIds,
    counts,
    entriesByUserId,
    activeList,
  };
}

export async function getUserActivity(userId, now = Date.now()) {
  if (!userId) return null;
  const snapshot = await getPresenceSnapshot(now);
  return snapshot.entriesByUserId.get(String(userId)) || null;
}

export function resetPresenceStore() {
  presenceStore.clear();
  lastPersistedStore.clear();
}
