// OpenTelemetry bootstrap. Loaded before the app with
// `node --import ./instrumentation.js server.js`, so libraries are patched
// before they are imported. Does nothing without OTEL_EXPORTER_OTLP_ENDPOINT.
import { register } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isMainThread } from "node:worker_threads";
import dotenv from "dotenv";

// Worker threads inherit --import. A second SDK inside every PDF worker would
// cost more CPU and memory than the parse itself.
if (isMainThread) {
  // Same files as config/loadEnv.js, which has not run yet
  const serverDir = path.dirname(fileURLToPath(import.meta.url));
  for (const file of [".env", "../.env.local", "../.env"]) {
    dotenv.config({ path: path.resolve(serverDir, file) });
  }

  if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT) await startTelemetry();
}

async function startTelemetry() {
  const SENSITIVE_QUERY_PARAMS = [
    "key", "token", "idToken", "access_token", "code", "sig", "Signature", "AWSAccessKeyId", "X-Goog-Signature",
  ];
  // Packages the app imports from ES modules need this loader hook to be
  // patched. Limited to the ones traced, so nothing else is rewritten.
  register("@opentelemetry/instrumentation/hook.mjs", import.meta.url, {
    data: { include: ["express", "pino", "http", "https", "node:http", "node:https"] },
  });

  const [
    { NodeSDK },
    { getNodeAutoInstrumentations },
    { OTLPTraceExporter },
    { OTLPMetricExporter },
    { OTLPLogExporter },
    { PeriodicExportingMetricReader },
    { BatchLogRecordProcessor },
  ] = await Promise.all([
    import("@opentelemetry/sdk-node"),
    import("@opentelemetry/auto-instrumentations-node"),
    import("@opentelemetry/exporter-trace-otlp-http"),
    import("@opentelemetry/exporter-metrics-otlp-http"),
    import("@opentelemetry/exporter-logs-otlp-http"),
    import("@opentelemetry/sdk-metrics"),
    import("@opentelemetry/sdk-logs"),
  ]);

  // The exporters read OTEL_EXPORTER_OTLP_ENDPOINT and add /v1/<signal>
  const sdk = new NodeSDK({
    serviceName: process.env.OTEL_SERVICE_NAME || "ai-mock-interview-api",
    traceExporter: new OTLPTraceExporter(),
    metricReaders: [new PeriodicExportingMetricReader({ exporter: new OTLPMetricExporter() })],
    logRecordProcessors: [new BatchLogRecordProcessor({ exporter: new OTLPLogExporter() })],
    instrumentations: [
      getNodeAutoInstrumentations({
        // Very high volume and low value on a 2-core box
        "@opentelemetry/instrumentation-fs": { enabled: false },
        "@opentelemetry/instrumentation-dns": { enabled: false },
        "@opentelemetry/instrumentation-net": { enabled: false },
        "@opentelemetry/instrumentation-http": {
          // Docker probes this every few seconds
          ignoreIncomingRequestHook: (req) => req.url === "/api/health",
          // Query strings can carry tokens. Separate settings for incoming
          // and outgoing requests.
          redactedQueryParams: SENSITIVE_QUERY_PARAMS,
          redactedQueryParamsServer: SENSITIVE_QUERY_PARAMS,
        },
        // config/logger.js adds trace_id and span_id itself. Log records are
        // still forwarded over OTLP, after pino has redacted them.
        "@opentelemetry/instrumentation-pino": { disableLogCorrelation: true },
      }),
    ],
  });

  sdk.start();

  // Called by the server's shutdown handler, after the last request has ended.
  // Capped so an unreachable collector cannot hold the process open.
  globalThis.__otelShutdown = () =>
    Promise.race([
      sdk.shutdown().catch((error) => console.error("OpenTelemetry shutdown failed:", error.message)),
      new Promise((resolve) => setTimeout(resolve, 3000).unref()),
    ]);
}
