// Turns Firebase popup errors and API failures into something a user can act on.
// Raw Firebase messages ("Firebase: Error (auth/...)") are never shown.

export const SIGN_IN_FALLBACK = "Sign-in failed. Please try again.";

const FIREBASE_MESSAGES = {
  "auth/popup-blocked":
    "Your browser blocked the sign-in popup. Allow popups for this site, then try again.",
  "auth/popup-closed-by-user":
    "The sign-in window was closed before you finished. Please try again.",
  "auth/cancelled-popup-request":
    "Another sign-in window is already open. Finish or close it, then try again.",
  "auth/network-request-failed":
    "Network error while contacting Google. Check your connection and try again.",
  "auth/user-disabled": "This account has been disabled.",
  "auth/operation-not-allowed":
    "Google sign-in is not enabled for this site. Please contact support.",
  "auth/invalid-api-key":
    "Sign-in is misconfigured on this site. Please contact support.",
  "auth/api-key-not-valid":
    "Sign-in is misconfigured on this site. Please contact support.",
  "auth/too-many-requests": "Too many attempts. Please wait a moment and try again.",
};

// Errors a user closing the window causes on purpose; not worth shouting about
export const isSilentCancel = (error) =>
  error?.code === "auth/popup-closed-by-user" ||
  error?.code === "auth/cancelled-popup-request";

export function getAuthErrorMessage(error, { hostname = window.location.hostname } = {}) {
  const code = error?.code;

  if (code === "auth/unauthorized-domain") {
    return `Google sign-in is not enabled for ${hostname}. The site owner must add this domain under Firebase > Authentication > Settings > Authorized domains.`;
  }
  if (code && FIREBASE_MESSAGES[code]) return FIREBASE_MESSAGES[code];

  // Our API answered: its message is already written for users
  const apiMessage = error?.response?.data?.message;
  if (typeof apiMessage === "string" && apiMessage.trim()) return apiMessage;

  // axios error without a response: offline, DNS, CORS or the server is down
  if (error?.isAxiosError || error?.request) {
    return "Cannot reach the server. Check your connection and try again.";
  }

  return SIGN_IN_FALLBACK;
}
