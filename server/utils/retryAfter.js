// Copies a Retry-After hint from a service error (for example the AI
// concurrency cap's 503) onto the HTTP response.
export const applyRetryAfter = (res, error) => {
  if (error?.retryAfterSeconds && typeof res?.set === "function") {
    res.set("Retry-After", String(error.retryAfterSeconds));
  }
};
