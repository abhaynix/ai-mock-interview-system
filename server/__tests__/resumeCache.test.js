import { jest } from "@jest/globals";
import crypto from "crypto";

const clientMock = {
  isReady: true,
  get: jest.fn(),
  set: jest.fn(),
};
let redisClient = clientMock;

jest.unstable_mockModule("../config/redis.js", () => ({
  getRedisClient: () => redisClient,
}));

const {
  cacheResumeExtraction,
  getCachedResumeExtraction,
  resumeCacheKey,
  RESUME_CACHE_TTL_SECONDS,
} = await import("../services/resumeCache.js");

const expectedKey = (text) =>
  `resume:v1:${crypto.createHash("sha256").update(text).digest("hex")}`;

describe("resume extraction cache", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    redisClient = clientMock;
    clientMock.isReady = true;
  });

  it("uses a versioned SHA-256 key and separates extraction schemas", () => {
    expect(resumeCacheKey("resume text")).toBe(expectedKey("resume text"));
    expect(resumeCacheKey("resume text", "profile")).toBe(
      expectedKey("resume text").replace("resume:v1:", "resume:v1:profile:"),
    );
  });

  it("stores JSON for 24 hours and reads parsed objects", async () => {
    const extraction = { role: "Engineer", skills: ["JavaScript"] };
    clientMock.get.mockResolvedValue(JSON.stringify(extraction));

    await cacheResumeExtraction("resume text", extraction);
    expect(RESUME_CACHE_TTL_SECONDS).toBe(86400);
    expect(clientMock.set).toHaveBeenCalledWith(
      expectedKey("resume text"),
      JSON.stringify(extraction),
      { EX: 86400 },
    );
    await expect(getCachedResumeExtraction("resume text")).resolves.toEqual(extraction);
  });

  it.each(["not-json", "[]", '"string"'])("treats invalid cache value %s as a miss", async (raw) => {
    clientMock.get.mockResolvedValue(raw);
    await expect(getCachedResumeExtraction("resume text")).resolves.toBeNull();
  });

  it("falls back on cache errors and when Valkey is unavailable", async () => {
    clientMock.get.mockRejectedValue(new Error("connection lost"));
    clientMock.set.mockRejectedValue(new Error("connection lost"));
    await expect(getCachedResumeExtraction("resume text")).resolves.toBeNull();
    await expect(cacheResumeExtraction("resume text", { role: "Engineer" })).resolves.toBeUndefined();

    redisClient = null;
    await expect(getCachedResumeExtraction("resume text")).resolves.toBeNull();
    await expect(cacheResumeExtraction("resume text", { role: "Engineer" })).resolves.toBeUndefined();
  });

  it("does not cache non-object values or call an unready client", async () => {
    await cacheResumeExtraction("resume text", ["not", "an", "object"]);
    clientMock.isReady = false;
    await cacheResumeExtraction("resume text", { role: "Engineer" });
    await expect(getCachedResumeExtraction("resume text")).resolves.toBeNull();
    expect(clientMock.get).not.toHaveBeenCalled();
    expect(clientMock.set).not.toHaveBeenCalled();
  });
});
