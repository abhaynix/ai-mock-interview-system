// Environment validation. Pure functions so they can be unit-tested; the boot
// sequence in config/loadEnv.js decides what to do with the result.

// Everything the server cannot run without. Firebase Admin is initialised when
// the auth controller is imported, so its credentials are required at boot too.
export const REQUIRED_ENV = [
  "MONGODB_URL",
  "JWT_SECRET",
  "CLIENT_URL",
  "GEMINI_API_KEY",
  "FIREBASE_PROJECT_ID",
  "FIREBASE_CLIENT_EMAIL",
  "FIREBASE_PRIVATE_KEY",
];

const PLACEHOLDER_PATTERN = /^(your[-_]|change[-_]?me|<)|change[-_]?me|replace[-_]?me/i;
const MIN_PRODUCTION_SECRET_LENGTH = 32;

const isBlank = (value) => typeof value !== "string" || value.trim() === "";

/**
 * Returns a list of human-readable problems with the environment (empty when
 * everything is fine). Never includes secret values in the messages.
 */
export function validateEnv(env = process.env) {
  const problems = [];
  const isProduction = env.NODE_ENV === "production";

  for (const name of REQUIRED_ENV) {
    if (isBlank(env[name])) {
      problems.push(`${name} is required but not set.`);
    }
  }

  if (!isBlank(env.MONGODB_URL) && !/^mongodb(\+srv)?:\/\//.test(env.MONGODB_URL.trim())) {
    problems.push("MONGODB_URL must start with mongodb:// or mongodb+srv://.");
  }

  if (!isBlank(env.CLIENT_URL)) {
    const origins = env.CLIENT_URL.split(",").map((o) => o.trim()).filter(Boolean);

    if (origins.length === 0) {
      problems.push("CLIENT_URL must contain at least one origin.");
    }

    for (const origin of origins) {
      let parsed;
      try {
        parsed = new URL(origin);
      } catch {
        problems.push(`CLIENT_URL contains an invalid URL: "${origin}".`);
        continue;
      }

      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        problems.push(`CLIENT_URL origins must use http or https: "${origin}".`);
      }
    }
  }

  // Firebase Admin parses the key when the auth controller is imported and
  // crashes with an opaque stack trace if it is malformed. Docker/env files
  // often store it with literal "\n" sequences, which is fine; a truncated or
  // unquoted value is the usual mistake.
  if (!isBlank(env.FIREBASE_PRIVATE_KEY) && !/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(env.FIREBASE_PRIVATE_KEY)) {
    problems.push(
      'FIREBASE_PRIVATE_KEY does not look like a PEM private key (expected "-----BEGIN PRIVATE KEY-----"). Wrap the value in double quotes and keep the \\n sequences.'
    );
  }

  if (!isBlank(env.PORT)) {
    const port = Number(env.PORT);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      problems.push("PORT must be an integer between 1 and 65535.");
    }
  }

  if (!isBlank(env.COOKIE_SAME_SITE) && !["lax", "strict", "none"].includes(env.COOKIE_SAME_SITE.trim().toLowerCase())) {
    problems.push('COOKIE_SAME_SITE must be one of "lax", "strict" or "none".');
  }

  if (isProduction) {
    if (!isBlank(env.JWT_SECRET)) {
      if (env.JWT_SECRET.length < MIN_PRODUCTION_SECRET_LENGTH) {
        problems.push(`JWT_SECRET must be at least ${MIN_PRODUCTION_SECRET_LENGTH} characters in production.`);
      }
      if (PLACEHOLDER_PATTERN.test(env.JWT_SECRET)) {
        problems.push("JWT_SECRET is still a placeholder value; set a real secret in production.");
      }
    }

    if (!isBlank(env.GEMINI_API_KEY) && PLACEHOLDER_PATTERN.test(env.GEMINI_API_KEY)) {
      problems.push("GEMINI_API_KEY is still a placeholder value.");
    }
  }

  return problems;
}

/** Throws one error listing every problem, so a misconfigured deploy is fixed in one pass. */
export function assertEnv(env = process.env) {
  const problems = validateEnv(env);

  if (problems.length > 0) {
    const error = new Error(
      `Invalid environment configuration:\n${problems.map((p) => `  - ${p}`).join("\n")}`
    );
    error.problems = problems;
    throw error;
  }
}
