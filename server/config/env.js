// Environment validation. Pure functions so they can be unit-tested; the boot
// sequence in config/loadEnv.js decides what to do with the result.

export const REQUIRED_ENV = [
  "DATABASE_URL",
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
  const hasFallbackAiKey = !isBlank(env.GROQ_API_KEY) || !isBlank(env.OPENROUTER_API_KEY);

  for (const name of REQUIRED_ENV) {
    if (name === "GEMINI_API_KEY" && hasFallbackAiKey) continue;
    if (isBlank(env[name])) {
      problems.push(`${name} is required but not set.`);
    }
  }

  const jwtSecret = !isBlank(env.JWT_ACCESS_SECRET)
    ? env.JWT_ACCESS_SECRET
    : !isBlank(env.JWT_SECRET)
      ? env.JWT_SECRET
      : "";

  if (!jwtSecret) {
    problems.push("JWT_ACCESS_SECRET (or JWT_SECRET) is required but not set.");
  }

  if (!isBlank(env.DATABASE_URL) && !/^postgres(ql)?:\/\//.test(env.DATABASE_URL.trim())) {
    problems.push("DATABASE_URL must start with postgresql:// or postgres://.");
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
    if (jwtSecret) {
      if (jwtSecret.length < MIN_PRODUCTION_SECRET_LENGTH) {
        problems.push(`JWT secret must be at least ${MIN_PRODUCTION_SECRET_LENGTH} characters in production.`);
      }
      if (PLACEHOLDER_PATTERN.test(jwtSecret)) {
        problems.push("JWT secret is still a placeholder value; set a real secret in production.");
      }
    }

    if (
      !hasFallbackAiKey &&
      !isBlank(env.GEMINI_API_KEY) &&
      PLACEHOLDER_PATTERN.test(env.GEMINI_API_KEY)
    ) {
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

export function validateStartupConfig(env = process.env) {
  const errors = validateEnv(env);
  return {
    valid: errors.length === 0,
    errors,
  };
}
