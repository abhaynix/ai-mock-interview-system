export const applyRetryAfter = (res, error) => {
  if (error?.retryAfterSeconds) {
    res.set("Retry-After", String(error.retryAfterSeconds));
  }
};
