import axios from "axios";
import logger from "../config/logger.js";

// Free-tier daily quotas differ sharply per model (gemini-3.6-flash allows only
// 20 requests/day, which this project exhausts immediately). The lite model has a
// far larger free quota and answers in ~1s, which is plenty for extraction and
// feedback. Swappable without a code change.
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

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
  try {
    if (
      !messages ||
      !Array.isArray(messages) ||
      messages.length === 0
    ) {
      throw new Error("Message array is empty.");
    }

    const contents = messages.map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [
        {
          text: String(message.content || ""),
        },
      ],
    }));

    const request = () =>
      axios.post(
        `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
        {
          contents,
          // gemini-3.x thinks by default, which pushed extraction latency past the
          // request timeout. Low thinking is plenty for extraction/feedback prompts.
          // ponytail: raise to "high" if answer quality regresses.
          generationConfig: { thinkingConfig: { thinkingLevel: "low" } },
        },
        {
          headers: {
            "x-goog-api-key": process.env.GEMINI_API_KEY,
            "Content-Type": "application/json",
          },

          // Bound the external request to prevent hanging requests. A full resume
          // extraction measures ~11s, so 15s raced the model and failed intermittently.
          timeout: configuredTimeoutMs(),
        }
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
          { model: MODEL, status, attempt, retryInMs: delay },
          "transient AI error, retrying"
        );
        await sleep(delay);
      }
    }

    // Gemini can split one answer across several parts (and interleave thought
    // parts), so reading parts[0] alone truncates the response mid-JSON.
    const content = (response?.data?.candidates?.[0]?.content?.parts ?? [])
      .filter((part) => !part.thought && typeof part.text === "string")
      .map((part) => part.text)
      .join("");

    if (!content || !content.trim()) {
      throw new Error("AI returned empty response");
    }

    return content;
  } catch (error) {
    if (
      error.message === "AI returned empty response" ||
      error.message === "Message array is empty."
    ) {
      throw error;
    }

    const status = error.response?.status;
    const upstream = redactSecrets(error.response?.data?.error?.message || error.message);

    // Log only the status and a redacted message, never the axios error object:
    // it carries the request config, including the x-goog-api-key header.
    logger.error(
      { model: MODEL, status: status ?? null, code: error.code, upstream },
      "Gemini request failed"
    );

    // Keep the upstream status/reason on the error so callers can map it to a
    // meaningful HTTP response instead of a blanket 502.
    const err = new Error("Gemini API Error");
    err.status = status;
    err.upstreamMessage = upstream;
    throw err;
  }
};