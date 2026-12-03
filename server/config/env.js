import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverDir = path.resolve(__dirname, "..");
const rootDir = path.resolve(serverDir, "..");

// Load server/.env first, then fall back to root .env.local and root .env.
// dotenv never overrides already-defined process.env variables.
for (const envPath of [
  path.join(serverDir, ".env"),
  path.join(rootDir, ".env.local"),
  path.join(rootDir, ".env"),
]) {
  dotenv.config({ path: envPath });
}

export function validateStartupConfig(env = process.env) {
  const errors = [];

  if (!env.DATABASE_URL || !String(env.DATABASE_URL).trim()) {
    errors.push("DATABASE_URL environment variable is required.");
  }

  const hasJwtSecret =
    Boolean(env.JWT_ACCESS_SECRET && String(env.JWT_ACCESS_SECRET).trim()) ||
    Boolean(env.JWT_SECRET && String(env.JWT_SECRET).trim());

  if (!hasJwtSecret) {
    errors.push("JWT_ACCESS_SECRET (or JWT_SECRET) environment variable is required.");
  }

  if (env.PORT !== undefined && env.PORT !== "") {
    const portNum = Number(env.PORT);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      errors.push("PORT must be a valid integer between 1 and 65535.");
    }
  }

  if (env.NODE_ENV === "production" && (!env.CLIENT_URL || !String(env.CLIENT_URL).trim())) {
    errors.push("CLIENT_URL environment variable is required in production.");
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
