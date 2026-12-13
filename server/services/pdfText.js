// Bounded queue in front of the PDF worker, so a burst of uploads cannot take
// every core or all the memory.
import { Worker } from "worker_threads";

const WORKER_URL = new URL("./pdfText.worker.js", import.meta.url);

const fail = (name, message) => Object.assign(new Error(message), { name });

export function createPdfExtractor({
  concurrency = 2,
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

  return function extractPdfText(buffer) {
    if (active < concurrency) return start(buffer);
    if (waiting.length >= maxQueued) {
      return Promise.reject(fail("PdfBusyError", "PDF parsing queue is full"));
    }
    return new Promise((resolve, reject) => {
      waiting.push(() => start(buffer).then(resolve, reject));
    });
  };
}

export const extractPdfText = createPdfExtractor();
