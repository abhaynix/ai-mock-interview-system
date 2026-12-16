import https from "https";
import { SpanStatusCode, trace } from "@opentelemetry/api";
import axios from "axios";
import logger from "../config/logger.js";

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile";
const DEFAULT_OPENROUTER_MODEL = "meta-llama/llama-3.3-70b-instruct:free";
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const PROVIDER_COOLDOWN_MS = 60_000;
const BUSY_RETRY_AFTER_SECONDS = 5;

const aiHttpsAgent = new https.Agent({ keepAlive: true, maxSockets: 50 });

const createSemaphore = (label, envName, fallback) => {
  let active = 0;
  const limit = () => {
    const parsed = Number.parseInt(process.env[envName], 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
  };

  return {
    acquire() {
      if (active >= limit()) {
        const error = new Error(`${label} is busy. Please try again shortly.`);
        error.status = 503;
        error.retryAfterSeconds = BUSY_RETRY_AFTER_SECONDS;
        error.headers = { "Retry-After": String(BUSY_RETRY_AFTER_SECONDS) };
        throw error;
      }
      active++;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        active--;
      };
    },
  };
};

const aiSemaphore = createSemaphore("AI service", "MAX_AI_CONCURRENT", 25);
const transcribeSemaphore = createSemaphore("Audio transcription", "MAX_TRANSCRIBE_CONCURRENT", 5);
const providerCooldownUntil = new Map();
let rotationCounter = 0;

export const resetAiProviderState = () => {
  providerCooldownUntil.clear();
  rotationCounter = 0;
};

const configuredKey = (name) => {
  const value = process.env[name];
  return typeof value === "string" && value.trim() ? value.trim() : "";
};

const getProviderPool = () => {
  const pool = [];
  const geminiKey = configuredKey("GEMINI_API_KEY");
  const groqKey = configuredKey("GROQ_API_KEY");
  const openRouterKey = configuredKey("OPENROUTER_API_KEY");

  if (geminiKey) pool.push({ name: "gemini", apiKey: geminiKey });
  if (groqKey) {
    pool.push({
      name: "groq",
      apiKey: groqKey,
      url: GROQ_URL,
      model: configuredKey("GROQ_MODEL") || DEFAULT_GROQ_MODEL,
      jsonMode: true,
    });
  }
  if (openRouterKey) {
    pool.push({
      name: "openrouter",
      apiKey: openRouterKey,
      url: OPENROUTER_URL,
      model: configuredKey("OPENROUTER_MODEL") || DEFAULT_OPENROUTER_MODEL,
      jsonMode: false,
    });
  }
  return pool;
};

const orderProviders = (pool) => {
  const now = Date.now();
  const healthy = pool.filter((provider) => (providerCooldownUntil.get(provider.name) ?? 0) <= now);
  const cooling = pool
    .filter((provider) => (providerCooldownUntil.get(provider.name) ?? 0) > now)
    .sort((a, b) => providerCooldownUntil.get(a.name) - providerCooldownUntil.get(b.name));

  if (healthy.length < 2) return [...healthy, ...cooling];
  const offset = rotationCounter++ % healthy.length;
  return [...healthy.slice(offset), ...healthy.slice(0, offset), ...cooling];
};

const markProviderCoolingDown = (provider, status) => {
  providerCooldownUntil.set(provider.name, Date.now() + PROVIDER_COOLDOWN_MS);
  logger.warn({ provider: provider.name, status, cooldownMs: PROVIDER_COOLDOWN_MS }, "AI provider cooling down");
};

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

const postWithRetry = async ({ request, model, provider, span, maxAttempts }) => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await request();
    } catch (requestError) {
      const status = requestError.response?.status;
      if (attempt >= maxAttempts || !isTransient(status)) throw requestError;

      const delay = retryDelayMs(requestError, attempt);
      logger.warn(
        { provider, model, status, attempt, retryInMs: delay },
        "transient AI error, retrying",
      );
      span?.setAttribute("ai.retry_count", attempt);
      await sleep(delay);
    }
  }
};

const callGeminiModel = async ({ model, apiKey, systemText, contents, span, maxAttempts }) => {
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
        httpsAgent: aiHttpsAgent,
      },
    );

  const response = await postWithRetry({ request, model, provider: "gemini", span, maxAttempts });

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

const callChatProvider = async ({ provider, messages, span, maxAttempts }) => {
  const request = () =>
    axios.post(
      provider.url,
      {
        model: provider.model,
        messages: messages.map((message) => ({
          role: message?.role === "system" || message?.role === "assistant" ? message.role : "user",
          content: String(message?.content || ""),
        })),
        ...(provider.jsonMode ? { response_format: { type: "json_object" } } : {}),
      },
      {
        headers: {
          Authorization: `Bearer ${provider.apiKey}`,
          "Content-Type": "application/json",
        },
        timeout: configuredTimeoutMs(),
        httpsAgent: aiHttpsAgent,
      },
    );

  const response = await postWithRetry({
    request,
    model: provider.model,
    provider: provider.name,
    span,
    maxAttempts,
  });
  const choice = response?.data?.choices?.[0];
  if (choice?.finish_reason === "content_filter") {
    const error = new Error("AI response was blocked by safety filters.");
    error.status = 502;
    throw error;
  }
  const text = typeof choice?.message?.content === "string" ? choice.message.content.trim() : "";
  if (!text) {
    const error = new Error("AI returned an empty response.");
    error.status = 502;
    throw error;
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
  for (const name of ["GEMINI_API_KEY", "GROQ_API_KEY", "OPENROUTER_API_KEY"]) {
    const apiKey = configuredKey(name);
    if (apiKey.length >= 8) safe = safe.split(apiKey).join("[redacted]");
  }
  return safe
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[redacted]")
    .replace(/gsk_[0-9A-Za-z]{20,}/g, "[redacted]")
    .replace(/sk-or-[0-9A-Za-z_-]{20,}/g, "[redacted]");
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

const toUpstreamError = (cause, { provider, model }) => {
  const isTimeout = isTimeoutError(cause);
  const upstreamStatus = cause.response?.status;
  const upstream = redactSecrets(cause.response?.data?.error?.message || cause.message);

  logger.error(
    { provider, model, status: upstreamStatus ?? null, code: cause.code, upstream },
    "AI provider request failed",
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
  error.upstreamStatus = upstreamStatus ?? null;
  error.upstreamMessage = upstream;
  return error;
};

const isBlockedOrEmpty = (error) =>
  error?.message === "AI returned an empty response." ||
  error?.message === "AI response was blocked by safety filters.";

const runWithGeminiModels = async ({ apiKey, systemText, contents, span, failFast = false }) => {
  const models = getCandidateModels();
  const maxAttempts = failFast ? 1 : MAX_ATTEMPTS;
  let lastCause = null;
  let lastModel = models[0];

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    lastModel = model;
    span?.setAttribute("ai.model", model);
    try {
      return await callGeminiModel({ model, apiKey, systemText, contents, span, maxAttempts });
    } catch (cause) {
      lastCause = cause;
      const hasNext = i < models.length - 1;
      const handingOver = failFast && isTransient(cause.response?.status);
      if (hasNext && !handingOver && shouldTryNextModel(cause)) {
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

  if (isBlockedOrEmpty(lastCause)) throw lastCause;
  throw toUpstreamError(lastCause, { provider: "gemini", model: lastModel });
};

const shouldFailOver = (error) => {
  if (isBlockedOrEmpty(error) || error.status === 504) return true;
  const upstream = error.upstreamStatus;
  if (isTransient(upstream) || upstream === 401 || upstream === 403 || upstream === 404) return true;
  return !upstream && error.status === 503;
};

const runProvider = async (provider, { messages, systemText, contents }, { span, failFast }) => {
  span?.setAttribute("ai.provider", provider.name);
  try {
    if (provider.name === "gemini") {
      return await runWithGeminiModels({ apiKey: provider.apiKey, systemText, contents, span, failFast });
    }

    span?.setAttribute("ai.model", provider.model);
    try {
      return await callChatProvider({
        provider,
        messages,
        span,
        maxAttempts: failFast ? 1 : MAX_ATTEMPTS,
      });
    } catch (cause) {
      if (isBlockedOrEmpty(cause)) throw cause;
      throw toUpstreamError(cause, { provider: provider.name, model: provider.model });
    }
  } catch (error) {
    if (isTransient(error.upstreamStatus)) {
      markProviderCoolingDown(provider, error.upstreamStatus);
    }
    throw error;
  }
};

const callAi = async (messages, span) => {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error("Message array is empty.");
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

  const providers = getProviderPool();
  if (providers.length === 0) {
    if (process.env.AI_STUDIO_MOCK_AI === "true") {
      span?.setAttribute("ai.provider", "mock");
      span?.setAttribute("ai.model", "mock");
      return buildMockAiResponse(messages);
    }
    const error = new Error("AI service is not configured.");
    error.status = 503;
    throw error;
  }

  const ordered = orderProviders(providers);
  let lastError;
  for (let index = 0; index < ordered.length; index++) {
    const provider = ordered[index];
    const hasNext = index < ordered.length - 1;
    try {
      return await runProvider(provider, { messages, systemText, contents }, { span, failFast: hasNext });
    } catch (error) {
      lastError = error;
      if (hasNext && shouldFailOver(error)) {
        logger.warn(
          {
            failedProvider: provider.name,
            nextProvider: ordered[index + 1].name,
            status: error.upstreamStatus ?? error.status ?? null,
          },
          "AI provider unavailable, failing over to next provider",
        );
        continue;
      }
      break;
    }
  }
  throw lastError;
};

export const askAi = async (messages) => {
  const release = aiSemaphore.acquire();
  try {
    return await tracer.startActiveSpan("gemini.askAi", async (span) => {
      span.setAttribute("ai.retry_count", 0);
      try {
        const text = await callAi(messages, span);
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
  } finally {
    release();
  }
};

export const transcribeAudio = async ({ buffer, mimeType }) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    const error = new Error("Audio recording is empty.");
    error.status = 400;
    throw error;
  }

  const apiKey = configuredKey("GEMINI_API_KEY");
  if (!apiKey) {
    if (process.env.AI_STUDIO_MOCK_AI === "true") {
      return "";
    }
    const error = new Error("AI service is not configured.");
    error.status = 503;
    throw error;
  }

  const release = transcribeSemaphore.acquire();
  try {
    const cleanMimeType =
      (mimeType || "audio/webm").split(";")[0].trim().toLowerCase() || "audio/webm";
    const raw = await runProvider(
      { name: "gemini", apiKey },
      {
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
      },
      { failFast: false },
    );
    const parsed = parseAiJson(raw);
    return typeof parsed?.transcript === "string" ? parsed.transcript.trim() : "";
  } finally {
    release();
  }
};
