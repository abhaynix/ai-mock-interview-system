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

// Only used by `npm run dev`; a production build never guesses where the API is.
const DEV_SERVER_URL = "http://localhost:8000";

// Needed for Google sign-in to work. storageBucket / messagingSenderId are
// optional because this app uses neither Storage nor Cloud Messaging.
const REQUIRED_FIREBASE_VARS = [
  "VITE_FIREBASE_API_KEY",
  "VITE_FIREBASE_AUTH_DOMAIN",
  "VITE_FIREBASE_PROJECT_ID",
  "VITE_FIREBASE_APP_ID",
];

const readVar = (name) => (typeof env[name] === "string" ? env[name].trim() : "");

const problems = [];

// VITE_SERVER_URL is the canonical name; VITE_API_URL is accepted as an alias.
let serverUrlValue = readVar("VITE_SERVER_URL") || readVar("VITE_API_URL");

if (!serverUrlValue) {
  if (isProduction) {
    problems.push("VITE_SERVER_URL (or VITE_API_URL) is not set, so the app does not know where the API is.");
  } else {
    serverUrlValue = DEV_SERVER_URL;
  }
}

if (serverUrlValue) {
  try {
    const { protocol } = new URL(serverUrlValue);
    if (protocol !== "http:" && protocol !== "https:") {
      problems.push(`VITE_SERVER_URL must start with http:// or https:// (got "${serverUrlValue}").`);
    }
  } catch {
    problems.push(`VITE_SERVER_URL is not a valid URL (got "${serverUrlValue}").`);
  }
}

const missingFirebase = REQUIRED_FIREBASE_VARS.filter((name) => !readVar(name));
// True when Google sign-in can be initialised. Code that touches Firebase checks
// this instead of crashing the whole app on a missing key.
export const isFirebaseConfigured = missingFirebase.length === 0;

if (missingFirebase.length > 0) {
  problems.push(`Missing Firebase settings: ${missingFirebase.join(", ")}.`);
}

if (problems.length > 0) {
  const message =
    "InterviewIQ configuration error:\n" +
    problems.map((problem) => `  - ${problem}`).join("\n") +
    "\nSee client/.env.example for the required variables.";

  // A production bundle with a broken config can never work: fail loudly.
  // In development just warn, so pages that do not need Firebase still load.
  if (isProduction) {
    throw new Error(message);
  }
  console.error(message);
}

const config = {
  serverUrl: (serverUrlValue || DEV_SERVER_URL).replace(/\/+$/, ""),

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

  app: {
    name: "InterviewIQ_AI",
    defaultCredits: 100,
  },
};

export const {
  serverUrl,
  firebase: firebaseConfig,
  auth: authConfig,
  app: appConfig,
} = config;
export default config;
