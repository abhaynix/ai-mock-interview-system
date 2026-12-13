import axios from "axios";
import logger from "../config/logger.js";

const DEFAULT_MODEL = "gemini-2.5-flash-lite";
const REQUEST_TIMEOUT_MS = 45000;

export const parseAiJson = (rawText) => {
  if (typeof rawText !== "string" || !rawText.trim()) {
    throw new SyntaxError("AI returned an empty JSON response.");
  }
  const cleaned = rawText
    .replace(/^\s*```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();
  return JSON.parse(cleaned);
};

// A full resume extraction measures ~11s on this model, and 15s raced it and
// failed intermittently, so the default is generous. Override per environment.
const DEFAULT_TIMEOUT_MS = 45000;
// AI_TIMEOUT_MS is the documented name; AI_REQUEST_TIMEOUT_MS is still honoured.
const configuredTimeoutMs = () =>
  positiveNumber(process.env.AI_TIMEOUT_MS ?? process.env.AI_REQUEST_TIMEOUT_MS, DEFAULT_TIMEOUT_MS) ||
  DEFAULT_TIMEOUT_MS;
const DEFAULT_RETRY_DELAY_MS = 1000;
const MAX_RETRY_AFTER_MS = 5000;
const MAX_ATTEMPTS = 3; // the first try plus two retries

// Quota (429) and server-side (5xx) failures are usually momentary; anything
// else (400 bad request, 401/403 bad key, ...) will fail again identically.
const isTransient = (status) => status === 429 || (status >= 500 && status <= 599);

const positiveNumber = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Respect a short Retry-After, but never stall a user request for long
// Exponential backoff: base, then 2x base
const retryDelayMs = (error, attempt) => {
  const base = positiveNumber(process.env.AI_RETRY_DELAY_MS, DEFAULT_RETRY_DELAY_MS) * 2 ** (attempt - 1);
  const retryAfterSeconds = Number(error.response?.headers?.["retry-after"]);

  if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0) {
    return Math.min(Math.max(base, retryAfterSeconds * 1000), MAX_RETRY_AFTER_MS);
  }
  return Math.min(base, MAX_RETRY_AFTER_MS);
};

// Upstream error text goes into logs and (outside production) API responses.
// It should never contain the key, but make sure of it.
const redactSecrets = (text) => {
  let safe = String(text ?? "");
  const apiKey = process.env.GEMINI_API_KEY;

  if (apiKey && apiKey.length >= 8) {
    safe = safe.split(apiKey).join("[redacted]");
  }
  // Google API keys have a recognisable shape; catch ones that are not ours too
  return safe.replace(/AIza[0-9A-Za-z_-]{20,}/g, "[redacted]");
};

export const askAi = async (messages) => {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error("Message array is empty.");
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const error = new Error("AI service is not configured.");
    error.status = 503;
    throw error;
  }

  const model = (process.env.GEMINI_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
  const systemText = messages
    .filter((message) => message?.role === "system")
    .map((message) => String(message.content || ""))
    .filter(Boolean)
    .join("\n");

  const contents = messages
    .filter((message) => message?.role !== "system")
    .map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: String(message.content || "") }],
    }));

  if (!contents.length) {
    throw new Error("User message is required.");
  }

  try {
    const request = () =>
      axios.post(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          ...(systemText ? { systemInstruction: { parts: [{ text: systemText }] } } : {}),
          contents,
          generationConfig: {
            responseMimeType: "application/json",
            thinkingConfig: { thinkingLevel: "low" },
          },
        },
        {
          headers: {
            "x-goog-api-key": apiKey,
            "Content-Type": "application/json",
          },
          timeout: configuredTimeoutMs(),
        },
      );

    let response;
    for (let attempt = 1; ; attempt++) {
      try {
        response = await request();
        break;
      } catch (requestError) {
        const status = requestError.response?.status;

        if (attempt >= MAX_ATTEMPTS || !isTransient(status)) {
          throw requestError;
        }

        const delay = retryDelayMs(requestError, attempt);
        logger.warn(
          { model, status, attempt, retryInMs: delay },
          "transient AI error, retrying",
        );
        await sleep(delay);
      }
    }

    const data = response?.data;

    const candidate = data?.candidates?.[0];
    if (candidate?.finishReason === "SAFETY" || candidate?.finishReason === "RECITATION") {
      const blockedError = new Error("AI response was blocked by safety filters.");
      blockedError.status = 502;
      throw blockedError;
    }

    const text = (candidate?.content?.parts || [])
      .filter((part) => !part.thought && typeof part.text === "string")
      .map((part) => part.text)
      .join("")
      .trim();

    if (!text) {
      const emptyError = new Error("AI returned an empty response.");
      emptyError.status = 502;
      throw emptyError;
    }

    return text;
  } catch (cause) {
    if (
      cause.message === "AI returned an empty response." ||
      cause.message === "AI response was blocked by safety filters."
    ) {
      throw cause;
    }

    const isTimeout =
      cause.code === "ECONNABORTED" ||
      cause.code === "ETIMEDOUT" ||
      /timeout/i.test(cause.message || "");

    const upstreamStatus = cause.response?.status;
    const upstream = redactSecrets(cause.response?.data?.error?.message || cause.message);

    logger.error(
      { model, status: upstreamStatus ?? null, code: cause.code, upstream },
      "Gemini request failed",
    );

    const error = new Error(
      isTimeout ? "AI service request timed out." : "AI service request failed.",
    );
    error.status =
      upstreamStatus === 429
        ? 429
        : isTimeout
          ? 504
          : upstreamStatus
            ? 502
            : 503;
    error.upstreamMessage = upstream;
    throw error;
  }
};
