import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const assetsDir = path.resolve(__dirname, "../dist/assets");

// Budgets (in KiB) chosen to catch regressions that pull lazy routes/SDKs back into initial load.
const BUDGETS = {
  entryJsRawKiB: 180,
  entryJsGzipKiB: 60,
  maxSingleJsRawKiB: 450,
  totalCssRawKiB: 160,
};

if (!fs.existsSync(assetsDir)) {
  console.error(`Bundle check failed: ${assetsDir} does not exist. Run "npm run build" first.`);
  process.exit(1);
}

const files = fs.readdirSync(assetsDir);
const jsFiles = files.filter((f) => f.endsWith(".js"));
const cssFiles = files.filter((f) => f.endsWith(".css"));

if (jsFiles.length === 0) {
  console.error("Bundle check failed: no JS chunks found in dist/assets.");
  process.exit(1);
}

const toKiB = (bytes) => bytes / 1024;
const measure = (file) => {
  const buf = fs.readFileSync(path.join(assetsDir, file));
  return {
    file,
    rawKiB: toKiB(buf.length),
    gzipKiB: toKiB(zlib.gzipSync(buf).length),
  };
};

const jsStats = jsFiles.map(measure).sort((a, b) => b.rawKiB - a.rawKiB);
const cssStats = cssFiles.map(measure);

const entryChunk = jsStats.find((s) => /^index-[^/]+\.js$/.test(s.file));
const largestChunk = jsStats[0];
const totalCssRawKiB = cssStats.reduce((sum, s) => sum + s.rawKiB, 0);

const failures = [];

if (!entryChunk) {
  failures.push("Missing entry chunk matching index-*.js");
} else {
  if (entryChunk.rawKiB > BUDGETS.entryJsRawKiB) {
    failures.push(
      `Entry chunk ${entryChunk.file} is ${entryChunk.rawKiB.toFixed(1)} KiB (budget: <= ${BUDGETS.entryJsRawKiB} KiB)`,
    );
  }
  if (entryChunk.gzipKiB > BUDGETS.entryJsGzipKiB) {
    failures.push(
      `Entry chunk ${entryChunk.file} gzip is ${entryChunk.gzipKiB.toFixed(1)} KiB (budget: <= ${BUDGETS.entryJsGzipKiB} KiB)`,
    );
  }
}

if (largestChunk.rawKiB > BUDGETS.maxSingleJsRawKiB) {
  failures.push(
    `Largest JS chunk ${largestChunk.file} is ${largestChunk.rawKiB.toFixed(1)} KiB (budget: <= ${BUDGETS.maxSingleJsRawKiB} KiB)`,
  );
}

if (totalCssRawKiB > BUDGETS.totalCssRawKiB) {
  failures.push(
    `Total CSS is ${totalCssRawKiB.toFixed(1)} KiB (budget: <= ${BUDGETS.totalCssRawKiB} KiB)`,
  );
}

console.log(
  `Bundle check summary: entry=${entryChunk?.file || "none"} (${entryChunk?.rawKiB.toFixed(1)} KiB / ${entryChunk?.gzipKiB.toFixed(1)} KiB gzip), largest=${largestChunk.file} (${largestChunk.rawKiB.toFixed(1)} KiB), css=${totalCssRawKiB.toFixed(1)} KiB`,
);

if (failures.length > 0) {
  for (const msg of failures) console.error(`BUDGET EXCEEDED: ${msg}`);
  process.exit(1);
}
