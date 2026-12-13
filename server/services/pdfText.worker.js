// Runs in a worker thread: PDF parsing is CPU-bound and would otherwise stall
// every other request on a small box.
import { parentPort, workerData } from "worker_threads";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";

try {
  const pdf = await pdfjsLib.getDocument({ data: workerData }).promise;
  const pages = [];
  // Sequential on purpose: one worker is one thread, so parallel page promises
  // only raise peak memory.
  for (let number = 1; number <= pdf.numPages; number++) {
    const page = await pdf.getPage(number);
    const content = await page.getTextContent();
    pages.push(content.items.map((item) => item.str).join(" "));
  }
  parentPort.postMessage({ text: pages.join("\n").replace(/\s+/g, " ").trim() });
} catch (error) {
  parentPort.postMessage({ error: { name: error.name, message: error.message } });
}
