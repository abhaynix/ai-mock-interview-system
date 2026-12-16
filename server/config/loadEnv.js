// Side-effect module: must be the FIRST import of server.js.
import crypto from "crypto";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import { validateEnv } from "./env.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverDir = path.resolve(__dirname, "..");
const rootDir = path.resolve(serverDir, "..");

for (const envPath of [
  path.join(serverDir, ".env"),
  path.join(rootDir, ".env.local"),
  path.join(rootDir, ".env"),
]) {
  dotenv.config({ path: envPath });
}

if (process.env.VERCEL && !process.env.CLIENT_URL) {
  const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  if (vercelHost) {
    process.env.CLIENT_URL = /^https?:\/\//i.test(vercelHost)
      ? vercelHost
      : `https://${vercelHost}`;
  }
}

const PLACEHOLDER_RE =
  /^(your[-_]|my[-_]|change[-_]?me|replace[-_]|placeholder|dummy|<)|your-project|firebase-adminsdk-x/i;
const isPlaceholder = (v) => typeof v === "string" && PLACEHOLDER_RE.test(v.trim());

const problems = validateEnv();
const hasPlaceholderDb = isPlaceholder(process.env.DATABASE_URL);
const hasPlaceholderGemini = isPlaceholder(process.env.GEMINI_API_KEY);
const hasFallbackAiKey = Boolean(process.env.GROQ_API_KEY?.trim() || process.env.OPENROUTER_API_KEY?.trim());
const hasUnusableGeminiPlaceholder = hasPlaceholderGemini && !hasFallbackAiKey;

if (hasPlaceholderGemini && hasFallbackAiKey) {
  delete process.env.GEMINI_API_KEY;
}

if (problems.length > 0 || hasPlaceholderDb || hasUnusableGeminiPlaceholder) {
  if (process.env.STRICT_ENV === "true") {
    console.error(
      `\nInvalid environment configuration:\n${problems.map((p) => `  - ${p}`).join("\n")}\n\nSee .env.example for the full list of variables.\n`,
    );
    process.exit(1);
  }

  console.warn(
    `[AI Studio] Starting with local fallback defaults (${problems.length} optional env var(s) not set).`,
  );

  if (hasPlaceholderDb) {
    delete process.env.DATABASE_URL;
  }

  // Ensure JWT signing works out of the box when no secrets are configured.
  if (!process.env.JWT_ACCESS_SECRET && !process.env.JWT_SECRET) {
    process.env.JWT_ACCESS_SECRET = crypto.randomBytes(32).toString("hex");
  }
  if (!process.env.JWT_REFRESH_SECRET && !process.env.JWT_SECRET) {
    process.env.JWT_REFRESH_SECRET = crypto.randomBytes(32).toString("hex");
  }
  if (!process.env.GEMINI_API_KEY || hasUnusableGeminiPlaceholder) {
    delete process.env.GEMINI_API_KEY;
    if (!hasFallbackAiKey) {
      process.env.AI_STUDIO_MOCK_AI = "true";
    }
  }
}
