import https from "node:https";
import { SpanStatusCode, trace } from "@opentelemetry/api";
import axios from "axios";
import logger from "../config/logger.js";

// Multi-provider AI client. The pool is built per request from whichever API
// keys are configured (Gemini, Groq, OpenRouter), so a Gemini-only setup works
// exactly as before. File name is historical.

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile";
const DEFAULT_OPENROUTER_MODEL = "meta-llama/llama-3.3-70b-instruct:free";

const PROVIDER_COOLDOWN_MS = 60_000;
const DEFAULT_MAX_AI_CONCURRENT = 25;
const DEFAULT_MAX_TRANSCRIBE_CONCURRENT = 5;
const BUSY_RETRY_AFTER_SECONDS = 5;

// One keep-alive pool for every outbound AI request, so bursts reuse TLS
// connections instead of paying a handshake each time.
export const aiHttpsAgent = new https.Agent({ keepAlive: true, maxSockets: 50 });

const envValue = (name) => (process.env[name] ?? "").trim();

const positiveInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

// ---------------------------------------------------------------------------
// Concurrency caps. In-process and per replica: over the cap we fail fast with
// 503 + Retry-After instead of queueing requests (memory, sockets, user wait).
// ---------------------------------------------------------------------------
const createSemaphore = (getLimit) => {
  let active = 0;
  return {
    tryAcquire() {
      if (active >= getLimit()) return null;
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

const aiSemaphore = createSemaphore(() =>
  positiveInt(process.env.MAX_AI_CONCURRENT, DEFAULT_MAX_AI_CONCURRENT),
);
const transcribeSemaphore = createSemaphore(() =>
  positiveInt(process.env.MAX_TRANSCRIBE_CONCURRENT, DEFAULT_MAX_TRANSCRIBE_CONCURRENT),
);

const busyError = (service) => {
  const error = new Error(`${service} is busy. Please retry shortly.`);
  error.status = 503;
  error.retryAfterSeconds = BUSY_RETRY_AFTER_SECONDS;
  error.headers = { "Retry-After": String(BUSY_RETRY_AFTER_SECONDS) };
  return error;
};

// ---------------------------------------------------------------------------
// Provider health: a provider that answers 429 or 5xx, or times out, sits out for 60s.
// ---------------------------------------------------------------------------
const cooldownUntil = new Map();
let rotationCursor = 0;

/** Clears cooldowns and the rotation cursor (used by tests). */
export const resetAiProviderState = () => {
  cooldownUntil.clear();
  rotationCursor = 0;
};

const isCoolingDown = (name, now) => (cooldownUntil.get(name) ?? 0) > now;
const markCooldown = (name) => cooldownUntil.set(name, Date.now() + PROVIDER_COOLDOWN_MS);

const getProviderPool = () => {
  const pool = [];

  const geminiKey = envValue("GEMINI_API_KEY");
  if (geminiKey) pool.push({ name: "gemini", kind: "gemini", apiKey: geminiKey });

  const groqKey = envValue("GROQ_API_KEY");
  if (groqKey) {
    pool.push({
      name: "groq",
      kind: "openai",
      apiKey: groqKey,
      url: GROQ_URL,
      model: envValue("GROQ_MODEL") || DEFAULT_GROQ_MODEL,
    });
  }

  const openRouterKey = envValue("OPENROUTER_API_KEY");
  if (openRouterKey) {
    pool.push({
      name: "openrouter",
      kind: "openai",
      apiKey: openRouterKey,
      url: OPENROUTER_URL,
      model: envValue("OPENROUTER_MODEL") || DEFAULT_OPENROUTER_MODEL,
    });
  }

  return pool;
};

// Healthy providers first, rotated round-robin so load (and free-tier quota)
// spreads evenly. Cooling-down providers go last, soonest-to-recover first:
// they are tried only after every healthy one failed, so a request never fails
// just because everything is cooling down, and a lone provider is never skipped.
const orderProviders = (pool) => {
  const now = Date.now();
  const healthy = pool.filter((provider) => !isCoolingDown(provider.name, now));
  const cooling = pool
    .filter((provider) => isCoolingDown(provider.name, now))
    .sort((a, b) => cooldownUntil.get(a.name) - cooldownUntil.get(b.name));

  if (healthy.length === 0) return cooling;
  const offset = rotationCursor++ % healthy.length;
  return [...healthy.slice(offset), ...healthy.slice(0, offset), ...cooling];
};

const getCandidateModels = () => {
  const primary = (process.env.GEMINI_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
  const fallbacks = (process.env.GEMINI_FALLBACK_MODELS || "")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  return [...new Set([primary, ...fallbacks])];
};

const EMPTY_MESSAGE = "AI returned an empty response.";
const BLOCKED_MESSAGE = "AI response was blocked by safety filters.";

const isTimeoutError = (cause) =>
  cause?.code === "ECONNABORTED" ||
  cause?.code === "ETIMEDOUT" ||
  /timeout/i.test(cause?.message || "");

const isEmptyOrBlocked = (cause) =>
  cause?.message === EMPTY_MESSAGE || cause?.message === BLOCKED_MESSAGE;

const shouldTryNextModel = (cause) => {
  if (isEmptyOrBlocked(cause)) return true;
  if (isTimeoutError(cause)) return true;
  const status = cause?.response?.status;
  return isTransient(status) || status === 404;
};

// Another provider can help unless the request itself is the problem
// (400/413/422 would fail identically everywhere) or the failure is a code bug.
const shouldFailOver = (cause) => {
  if (isEmptyOrBlocked(cause) || isTimeoutError(cause)) return true;
  const status = cause?.response?.status;
  if (status) return ![400, 413, 422].includes(status);
  return Boolean(cause?.code || cause?.isAxiosError);
};

// Rate limits (429), server errors (5xx) and timeouts put a provider on cooldown
// so concurrent requests skip it at once instead of each waiting out its timeout.
const shouldCoolDown = (cause) =>
  isTimeoutError(cause) || isTransient(cause?.response?.status);

// Quota (429) and server-side (5xx) failures are usually momentary; anything
// else (400 bad request, 401/403 bad key, ...) will fail again identically.
const isTransient = (status) => status === 429 || (status >= 500 && status <= 599);

const taggedError = (message) => {
  const error = new Error(message);
  error.status = 502;
  return error;
};

// Shared retry loop: the first try plus retries on transient errors with backoff
const postWithRetry = async ({ request, provider, model, span, maxAttempts }) => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await request();
    } catch (requestError) {
      const status = requestError.response?.status;

      if (attempt >= maxAttempts || !isTransient(status)) {
        throw requestError;
      }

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
  const response = await postWithRetry({
    provider: "gemini",
    model,
    span,
    maxAttempts,
    request: () =>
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
      ),
  });

  const candidate = response?.data?.candidates?.[0];
  if (candidate?.finishReason === "SAFETY" || candidate?.finishReason === "RECITATION") {
    throw taggedError(BLOCKED_MESSAGE);
  }

  const text = (candidate?.content?.parts || [])
    .filter((part) => !part.thought && typeof part.text === "string")
    .map((part) => part.text)
    .join("")
    .trim();

  if (!text) {
    throw taggedError(EMPTY_MESSAGE);
  }

  return text;
};

// OpenRouter can report an upstream failure inside an HTTP 200 body
const throwIfBodyError = (data) => {
  if (!data?.error) return;
  const code = Number(data.error.code ?? data.error.status);
  const message = String(data.error.message || "upstream error");
  throw Object.assign(new Error(message), {
    response: {
      status: Number.isInteger(code) && code >= 400 ? code : 502,
      headers: {},
      data: { error: { message } },
    },
  });
};

const callOpenAiCompatible = async ({ provider, messages, span, maxAttempts }) => {
  const response = await postWithRetry({
    provider: provider.name,
    model: provider.model,
    span,
    maxAttempts,
    request: async () => {
      const result = await axios.post(
        provider.url,
        {
          model: provider.model,
          messages: messages.map((message) => ({
            role: message.role === "assistant" || message.role === "system" ? message.role : "user",
            content: String(message.content || ""),
          })),
          response_format: { type: "json_object" },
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
      throwIfBodyError(result?.data);
      return result;
    },
  });

  const choice = response?.data?.choices?.[0];
  if (choice?.finish_reason === "content_filter") {
    throw taggedError(BLOCKED_MESSAGE);
  }

  const text = typeof choice?.message?.content === "string" ? choice.message.content.trim() : "";
  if (!text) {
    throw taggedError(EMPTY_MESSAGE);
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
// It should never contain a key, but make sure of it.
const redactSecrets = (text) => {
  let safe = String(text ?? "");

  for (const name of ["GEMINI_API_KEY", "GROQ_API_KEY", "OPENROUTER_API_KEY"]) {
    const apiKey = process.env[name];
    if (apiKey && apiKey.length >= 8) {
      safe = safe.split(apiKey).join("[redacted]");
    }
  }
  // Provider keys have recognisable shapes; catch ones that are not ours too
  return safe
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[redacted]")
    .replace(/gsk_[0-9A-Za-z]{20,}/g, "[redacted]")
    .replace(/sk-or-v1-[0-9A-Za-z]{20,}/g, "[redacted]");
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

// Runs one Gemini request across its model fallbacks (GEMINI_FALLBACK_MODELS).
// Throws the raw cause; the caller decides on failover and error mapping.
const runGeminiProvider = async ({ provider, systemText, contents, span, maxAttempts }) => {
  const models = getCandidateModels();
  let lastCause = null;

  span?.setAttribute("ai.provider", provider.name);

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    span?.setAttribute("ai.model", model);
    try {
      return await callGeminiModel({
        model,
        apiKey: provider.apiKey,
        systemText,
        contents,
        span,
        maxAttempts,
      });
    } catch (cause) {
      cause.aiProvider = provider.name;
      cause.aiModel = model;
      lastCause = cause;
      const hasNext = i < models.length - 1;
      if (hasNext && shouldTryNextModel(cause)) {
        logger.warn(
          {
            provider: provider.name,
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

  throw lastCause;
};

const runOpenAiProvider = async ({ provider, messages, span, maxAttempts }) => {
  span?.setAttribute("ai.provider", provider.name);
  span?.setAttribute("ai.model", provider.model);
  try {
    return await callOpenAiCompatible({ provider, messages, span, maxAttempts });
  } catch (cause) {
    cause.aiProvider = provider.name;
    cause.aiModel = provider.model;
    throw cause;
  }
};

// Maps the last provider failure to the error callers see (caller throws it)
const toServiceError = (cause) => {
  if (isEmptyOrBlocked(cause)) {
    return cause;
  }

  const isTimeout = isTimeoutError(cause);
  const upstreamStatus = cause.response?.status;
  const upstream = redactSecrets(cause.response?.data?.error?.message || cause.message);

  logger.error(
    {
      provider: cause.aiProvider ?? null,
      model: cause.aiModel ?? null,
      status: upstreamStatus ?? null,
      code: cause.code,
      upstream,
    },
    "AI request failed",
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
  return error;
};

// Tries the pool in rotation order. With one provider this is the old behaviour
// (retries and model fallbacks). With several, a provider that fails gets one
// attempt per model, then the request moves on instead of waiting on backoff.
const runWithProviders = async ({ pool, messages, systemText, contents, span }) => {
  const ordered = orderProviders(pool);
  let lastCause = null;

  for (let i = 0; i < ordered.length; i++) {
    const provider = ordered[i];
    const hasNext = i < ordered.length - 1;
    const maxAttempts = hasNext ? 1 : MAX_ATTEMPTS;

    try {
      return provider.kind === "gemini"
        ? await runGeminiProvider({ provider, systemText, contents, span, maxAttempts })
        : await runOpenAiProvider({ provider, messages, span, maxAttempts });
    } catch (cause) {
      lastCause = cause;
      const coolDown = shouldCoolDown(cause);
      if (coolDown) markCooldown(provider.name);

      if (hasNext && shouldFailOver(cause)) {
        logger.warn(
          {
            provider: provider.name,
            nextProvider: ordered[i + 1].name,
            status: cause.response?.status ?? cause.status ?? null,
            cooldownMs: coolDown ? PROVIDER_COOLDOWN_MS : 0,
          },
          "AI provider unavailable, failing over to next provider",
        );
        continue;
      }
      break;
    }
  }

  throw toServiceError(lastCause);
};

// Span attributes never carry prompts, answers, keys or upstream error text
export const askAi = (messages) =>
  tracer.startActiveSpan("gemini.askAi", async (span) => {
    span.setAttribute("ai.retry_count", 0);
    try {
      const text = await callProviders(messages, span);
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

const callProviders = async (messages, span) => {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error("Message array is empty.");
  }

  const pool = getProviderPool();
  if (pool.length === 0) {
    if (process.env.AI_STUDIO_MOCK_AI === "true") {
      span.setAttribute("ai.provider", "mock");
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

  const release = aiSemaphore.tryAcquire();
  if (!release) {
    logger.warn("AI concurrency cap reached, rejecting request");
    throw busyError("AI service");
  }

  try {
    return await runWithProviders({ pool, messages, systemText, contents, span });
  } finally {
    release();
  }
};

/**
 * Transcribes a recorded interview answer audio buffer via Gemini. Audio input
 * is Gemini specific, so this path does not use the provider pool.
 */
export const transcribeAudio = async ({ buffer, mimeType }) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    const error = new Error("Audio recording is empty.");
    error.status = 400;
    throw error;
  }

  const apiKey = envValue("GEMINI_API_KEY");
  if (!apiKey) {
    if (process.env.AI_STUDIO_MOCK_AI === "true") {
      return "";
    }
    const error = new Error("AI service is not configured.");
    error.status = 503;
    throw error;
  }

  const release = transcribeSemaphore.tryAcquire();
  if (!release) {
    logger.warn("Transcription concurrency cap reached, rejecting request");
    throw busyError("Transcription service");
  }

  try {
    const cleanMimeType = (mimeType || "audio/webm").split(";")[0].trim().toLowerCase() || "audio/webm";
    let raw;
    try {
      raw = await runGeminiProvider({
        provider: { name: "gemini", kind: "gemini", apiKey },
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
        maxAttempts: MAX_ATTEMPTS,
      });
    } catch (cause) {
      throw toServiceError(cause);
    }

    const parsed = parseAiJson(raw);
    return typeof parsed?.transcript === "string" ? parsed.transcript.trim() : "";
  } finally {
    release();
  }
};
