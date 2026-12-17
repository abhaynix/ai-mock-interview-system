// Bounded queue in front of the PDF worker, so a burst of uploads cannot take
// every core or all the memory.
import { Worker } from "worker_threads";
import { SpanStatusCode, trace } from "@opentelemetry/api";

const WORKER_URL = new URL("./pdfText.worker.js", import.meta.url);

const tracer = trace.getTracer("ai-mock-interview-api");

const fail = (name, message) => Object.assign(new Error(message), { name });

const defaultConcurrency = () => {
  const parsed = Number.parseInt(process.env.PDF_WORKERS, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 2;
};

export function createPdfExtractor({
  concurrency = defaultConcurrency(),
  maxQueued = 20,
  timeoutMs = 20000,
  workerUrl = WORKER_URL,
} = {}) {
  let active = 0;
  const waiting = [];

  const run = (buffer) =>
    new Promise((resolve, reject) => {
      // Copy out of Node's shared pool so the memory can be moved to the worker
      const data = new Uint8Array(buffer);
      const worker = new Worker(workerUrl, {
        workerData: data,
        transferList: [data.buffer],
        resourceLimits: { maxOldGenerationSizeMb: 256 },
      });

      const timer = setTimeout(() => {
        reject(fail("PdfTimeoutError", "PDF parsing timed out"));
        worker.terminate();
      }, timeoutMs);

      worker.once("message", ({ text, error }) => {
        if (error) reject(fail(error.name, error.message));
        else resolve(text);
      });
      worker.once("error", reject);
      // The slot is free only once the thread is really gone
      worker.once("exit", () => {
        clearTimeout(timer);
        reject(new Error("PDF worker exited without a result"));
        active--;
        waiting.shift()?.();
      });
    });

  const start = (buffer) => {
    active++;
    try {
      return run(buffer);
    } catch (error) {
      active--;
      return Promise.reject(error);
    }
  };

  const enqueue = (buffer) => {
    if (active < concurrency) return start(buffer);
    if (waiting.length >= maxQueued) {
      return Promise.reject(fail("PdfBusyError", "PDF parsing queue is full"));
    }
    return new Promise((resolve, reject) => {
      waiting.push(() => start(buffer).then(resolve, reject));
    });
  };

  // The span covers time spent queued as well as parsing
  return function extractPdfText(buffer) {
    return tracer.startActiveSpan("pdf.extractText", async (span) => {
      const startedAt = performance.now();
      span.setAttribute("queue.length", waiting.length);
      try {
        return await enqueue(buffer);
      } catch (error) {
        span.setAttribute("error.type", error.name);
        span.setStatus({ code: SpanStatusCode.ERROR });
        throw error;
      } finally {
        span.setAttribute("pdf.duration_ms", Math.round(performance.now() - startedAt));
        span.end();
      }
    });
  };
}

// PDF_WORKERS sets the parsing threads per API process (default 2). Compose
// runs 2 replicas with PDF_WORKERS=1, one thread per core.
const pdfWorkers = Number.parseInt(process.env.PDF_WORKERS, 10);

export const extractPdfText = createPdfExtractor(
  Number.isInteger(pdfWorkers) && pdfWorkers > 0 ? { concurrency: pdfWorkers } : {},
);
