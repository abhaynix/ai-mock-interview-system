import { isSpanContextValid, trace } from "@opentelemetry/api";
import pino from "pino";

// Structured JSON logs (one object per line) for log shippers. Secrets must
// never reach the logs: auth cookies/headers are redacted here, request bodies
// are never logged, and query strings are stripped by the request serializer
// in app.js.
const defaultLevel = process.env.NODE_ENV === "test" ? "silent" : "info";

// Lets a log line be joined to its trace. Empty when tracing is off.
export const traceContext = () => {
  const context = trace.getActiveSpan()?.spanContext();
  return context && isSpanContextValid(context)
    ? { trace_id: context.traceId, span_id: context.spanId }
    : {};
};

const logger = pino({
  mixin: traceContext,
  level: process.env.LOG_LEVEL || defaultLevel,
  base: { service: "ai-mock-interview-api" },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      'res.headers["set-cookie"]',
      "*.password",
      "*.token",
      "*.idToken",
      "*.apiKey",
      "*.secret",
    ],
    censor: "[redacted]",
  },
});

export default logger;
