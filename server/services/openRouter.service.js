import axios from "axios";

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
    const { data } = await axios.post(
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
        timeout: REQUEST_TIMEOUT_MS,
      },
    );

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

    const error = new Error(
      isTimeout ? "AI service request timed out." : "AI service request failed.",
    );
    error.status =
      cause.response?.status === 429
        ? 429
        : isTimeout
          ? 504
          : cause.response?.status
            ? 502
            : 503;
    error.upstreamMessage = cause.response?.data?.error?.message || cause.message;
    console.error(`Gemini request failed (${error.status}): ${error.upstreamMessage}`);
    throw error;
  }
};
