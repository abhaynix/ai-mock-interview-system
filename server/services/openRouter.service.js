import { SpanStatusCode, trace } from "@opentelemetry/api";
import axios from "axios";
import logger from "../config/logger.js";

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const REQUEST_TIMEOUT_MS = 45000;

const getCandidateModels = () => {
  const primary = (process.env.GEMINI_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
  const fallbacks = (process.env.GEMINI_FALLBACK_MODELS || "")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  return [...new Set([primary, ...fallbacks])];
};

const isTimeoutError = (cause) =>
  cause?.code === "ECONNABORTED" ||
  cause?.code === "ETIMEDOUT" ||
  /timeout/i.test(cause?.message || "");

const shouldTryNextModel = (cause) => {
  if (
    cause?.message === "AI returned an empty response." ||
    cause?.message === "AI response was blocked by safety filters."
  ) {
    return true;
  }
  if (isTimeoutError(cause)) return true;
  const status = cause?.response?.status;
  return isTransient(status) || status === 404;
};

const callGeminiModel = async ({ model, apiKey, systemText, contents, span }) => {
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
      span?.setAttribute("ai.retry_count", attempt);
      await sleep(delay);
    }
  }

  const candidate = response?.data?.candidates?.[0];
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
};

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

const buildMockAiResponse = (messages) => {
  const systemText = messages
    .filter((m) => m?.role === "system")
    .map((m) => String(m.content || ""))
    .join("\n");
  const userText = messages
    .filter((m) => m?.role !== "system")
    .map((m) => String(m.content || ""))
    .join("\n");

  if (/Extract structured data from resume/i.test(systemText)) {
    return JSON.stringify({
      role: "Full-Stack Software Engineer",
      experience: "3 years",
      projects: [
        "Real-Time Analytics Dashboard",
        "Automated CI/CD Deployment Pipeline",
        "Customer Portal Redesign",
      ],
      skills: ["JavaScript", "TypeScript", "React", "Node.js", "PostgreSQL", "REST APIs"],
    });
  }

  if (/Generate EXACTLY 5 interview questions/i.test(systemText)) {
    const roleMatch = userText.match(/Role:\s*([^\n]+)/i);
    const modeMatch = userText.match(/InterviewMode:\s*([^\n]+)/i);
    const role = (roleMatch?.[1] || "Software Engineer").trim();
    const mode = (modeMatch?.[1] || "Technical").trim();

    if (/behavioral|hr/i.test(mode)) {
      return JSON.stringify({
        questions: [
          `Tell me about a time you took ownership of a challenging ${role} deliverable under a tight deadline.`,
          `Describe a situation where you disagreed with a teammate on a technical approach and how you resolved it.`,
          `Can you share an example of constructive feedback you received recently and how it changed your work?`,
          `Tell me about a project that did not go as planned and what you learned from handling the setback.`,
          `Describe how you mentor or unblock teammates when competing priorities create pressure across your team.`,
        ],
      });
    }

    if (/system/i.test(mode)) {
      return JSON.stringify({
        questions: [
          `How would you structure the core API and data model for a collaborative workspace serving ${role} teams?`,
          `What caching and indexing strategies would you apply to keep read latency low as traffic grows rapidly?`,
          `How would you design a reliable background job pipeline that handles retries and avoids duplicate processing?`,
          `Walk me through how you would monitor, alert on, and mitigate a sudden spike in error rates.`,
          `How would you evolve a monolithic service into modular components without interrupting active production users?`,
        ],
      });
    }

    return JSON.stringify({
      questions: [
        `What core tools and patterns do you rely on most in your day-to-day work as a ${role}?`,
        `How do you structure automated tests to catch regressions quickly without slowing down feature delivery?`,
        `Walk me through how you debug a subtle production issue that you cannot immediately reproduce locally.`,
        `How do you evaluate performance bottlenecks and decide which optimizations will deliver the biggest user impact?`,
        `Describe an architectural trade-off you made recently and how you would refine it knowing what you know today.`,
      ],
    });
  }

  const answerMatch = userText.match(/Answer:\s*([\s\S]*)$/i);
  const candidateAnswer = (answerMatch?.[1] || "").trim();
  const wordCount = candidateAnswer ? candidateAnswer.split(/\s+/).length : 0;
  const baseScore = wordCount >= 35 ? 8 : wordCount >= 18 ? 7 : wordCount >= 8 ? 6 : 4;

  return JSON.stringify({
    technicalAccuracy: baseScore,
    relevance: Math.min(10, baseScore + 1),
    completeness: Math.max(3, baseScore - 1),
    communication: Math.min(10, baseScore + 1),
    confidence: baseScore,
    finalScore: baseScore,
    feedback:
      wordCount >= 18
        ? "Clear, relevant explanation with solid structure. Adding a concrete metric or real project outcome would strengthen it further."
        : "Good starting point that addresses the core idea. Expanding with specific examples and trade-offs will make your answer stronger.",
    strengths: [
      "Directly addresses the question with clear phrasing",
      "Logical flow that is easy for an interviewer to follow",
    ],
    weaknesses: [
      "Could include more concrete metrics or edge-case considerations",
    ],
    suggestions: [
      "Anchor your explanation with a brief real-world example and measurable impact",
      "Explicitly state key trade-offs behind your chosen approach",
    ],
    suggestedAnswer:
      "Start with a concise one-sentence summary of your approach, walk through two concrete implementation steps or trade-offs, and finish with the measurable outcome you observed in practice.",
  });
};

const tracer = trace.getTracer("ai-mock-interview-api");

const runWithGeminiModels = async ({ apiKey, systemText, contents, span }) => {
  const models = getCandidateModels();
  let lastCause = null;
  let lastModel = models[0];

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    lastModel = model;
    span?.setAttribute("ai.model", model);
    try {
      return await callGeminiModel({ model, apiKey, systemText, contents, span });
    } catch (cause) {
      lastCause = cause;
      const hasNext = i < models.length - 1;
      if (hasNext && shouldTryNextModel(cause)) {
        logger.warn(
          {
            failedModel: model,
            nextModel: models[i + 1],
            status: cause.response?.status ?? cause.status ?? null,
          },
          "Gemini model unavailable, falling back to next model",
        );
        continue;
      }
      break;
    }
  }

  const cause = lastCause;
  if (
    cause.message === "AI returned an empty response." ||
    cause.message === "AI response was blocked by safety filters."
  ) {
    throw cause;
  }

  const isTimeout = isTimeoutError(cause);
  const upstreamStatus = cause.response?.status;
  const upstream = redactSecrets(cause.response?.data?.error?.message || cause.message);

  logger.error(
    { model: lastModel, status: upstreamStatus ?? null, code: cause.code, upstream },
    "Gemini request failed",
  );

  const error = new Error(
    isTimeout ? "AI service request timed out." : "AI service request failed.",
  );
  error.status =
    upstreamStatus === 429
      ? 429
      : upstreamStatus === 503
        ? 503
        : isTimeout
          ? 504
          : upstreamStatus
            ? 502
            : 503;
  error.upstreamMessage = upstream;
  throw error;
};

// Span attributes never carry prompts, answers, the key or upstream error text
export const askAi = (messages) =>
  tracer.startActiveSpan("gemini.askAi", async (span) => {
    span.setAttribute("ai.retry_count", 0);
    try {
      const text = await callGemini(messages, span);
      span.setStatus({ code: SpanStatusCode.OK });
      return text;
    } catch (error) {
      if (error.status) span.setAttribute("ai.error.status", error.status);
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw error;
    } finally {
      span.end();
    }
  });

const callGemini = async (messages, span) => {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error("Message array is empty.");
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    if (process.env.AI_STUDIO_MOCK_AI === "true") {
      span.setAttribute("ai.model", "mock");
      return buildMockAiResponse(messages);
    }
    const error = new Error("AI service is not configured.");
    error.status = 503;
    throw error;
  }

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

  return runWithGeminiModels({ apiKey, systemText, contents, span });
};

/** Transcribes a recorded interview answer audio buffer via Gemini. */
export const transcribeAudio = async ({ buffer, mimeType }) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    const error = new Error("Audio recording is empty.");
    error.status = 400;
    throw error;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    if (process.env.AI_STUDIO_MOCK_AI === "true") {
      return "";
    }
    const error = new Error("AI service is not configured.");
    error.status = 503;
    throw error;
  }

  const cleanMimeType = (mimeType || "audio/webm").split(";")[0].trim().toLowerCase() || "audio/webm";
  const raw = await runWithGeminiModels({
    apiKey,
    systemText:
      'Transcribe the candidate\'s spoken interview answer accurately. Return strictly JSON: {"transcript": "string"}. If there is no intelligible speech, return {"transcript": ""}.',
    contents: [
      {
        role: "user",
        parts: [
          { text: "Transcribe this spoken interview answer." },
          {
            inlineData: {
              mimeType: cleanMimeType,
              data: buffer.toString("base64"),
            },
          },
        ],
      },
    ],
  });

  const parsed = parseAiJson(raw);
  return typeof parsed?.transcript === "string" ? parsed.transcript.trim() : "";
};
