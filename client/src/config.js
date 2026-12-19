/**
 * InterviewIQ_AI — Centralized Frontend Configuration
 * Single source of truth for all environment variables.
 * Everything must be prefixed with VITE_ to be exposed to client code.
 *
 * Vite inlines these values at BUILD time, so they must be present when
 * `npm run build` runs (in Docker: as build args), not just when the
 * container starts.
 */
const env = import.meta.env;
const isProduction = env.PROD;

// Needed for Google sign-in to work. storageBucket / messagingSenderId are
// optional because this app uses neither Storage nor Cloud Messaging.
const REQUIRED_FIREBASE_VARS = [
  "VITE_FIREBASE_API_KEY",
  "VITE_FIREBASE_AUTH_DOMAIN",
  "VITE_FIREBASE_PROJECT_ID",
  "VITE_FIREBASE_APP_ID",
];

const readVar = (name) => (typeof env[name] === "string" ? env[name].trim() : "");
const PLACEHOLDER_RE = /^(your[-_]|change[-_]?me|replace[-_]?me|placeholder|<)|your-project/i;
const isConfiguredValue = (value) => Boolean(value) && !PLACEHOLDER_RE.test(value);

const problems = [];

// VITE_SERVER_URL is the canonical name; VITE_API_URL is accepted as an alias.
// When served from the same Express origin, an empty baseURL routes /api/* cleanly.
let serverUrlValue = readVar("VITE_SERVER_URL") || readVar("VITE_API_URL");

if (serverUrlValue) {
  try {
    const parsed = new URL(serverUrlValue);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      problems.push(`VITE_SERVER_URL must start with http:// or https:// (got "${serverUrlValue}").`);
      serverUrlValue = "";
    } else if (
      typeof window !== "undefined" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") &&
      parsed.origin !== window.location.origin
    ) {
      // Ignore stale local dev port (e.g. http://localhost:8000) when served same-origin
      serverUrlValue = "";
    }
  } catch {
    problems.push(`VITE_SERVER_URL is not a valid URL (got "${serverUrlValue}").`);
    serverUrlValue = "";
  }
}

const missingFirebase = REQUIRED_FIREBASE_VARS.filter((name) => !isConfiguredValue(readVar(name)));
// True when Google sign-in can be initialised. Code that touches Firebase checks
// this instead of crashing the whole app on a missing or placeholder key.
export const isFirebaseConfigured = missingFirebase.length === 0;

if (missingFirebase.length > 0 && !isProduction) {
  console.warn(
    `Firebase client settings not set (${missingFirebase.join(", ")}); demo sign-in fallback active.`,
  );
}

if (problems.length > 0) {
  console.warn(
    "InterviewIQ configuration notice:\n" +
      problems.map((problem) => `  - ${problem}`).join("\n"),
  );
}

const config = {
  serverUrl: serverUrlValue ? serverUrlValue.replace(/\/+$/, "") : "",

  firebase: {
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: env.VITE_FIREBASE_APP_ID,
  },

  auth: {
    cookieName: "token",
    cookieDomain: env.VITE_COOKIE_DOMAIN || undefined,
  },

  payments: {
    razorpayKeyId: isConfiguredValue(readVar("VITE_RAZORPAY_KEY_ID"))
      ? readVar("VITE_RAZORPAY_KEY_ID")
      : "",
  },

  app: {
    name: readVar("VITE_BRAND_NAME") || "PrepVisor",
    brandName: readVar("VITE_BRAND_NAME") || "PrepVisor",
    supportEmail: readVar("VITE_SUPPORT_EMAIL") || "support@abhay.runs-on.dev",
    defaultCredits: 100,
  },
};

export const {
  serverUrl,
  firebase: firebaseConfig,
  auth: authConfig,
  payments: paymentConfig,
  app: appConfig,
} = config;
export default config;
