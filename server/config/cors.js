// CLIENT_URL may hold several comma-separated origins, e.g.
//   CLIENT_URL=https://app.example.com,https://staging.example.com
export const parseAllowedOrigins = (value = "") =>
  String(value)
    .split(",")
    // An Origin header never has a trailing slash, so tolerate one in config
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);

export const createCorsOptions = (clientUrl = process.env.CLIENT_URL) => {
  const allowedOrigins = new Set(parseAllowedOrigins(clientUrl));

  return {
    origin(origin, callback) {
      // No Origin header: same-origin requests, curl, health checks and other
      // server-to-server calls. CORS only constrains browsers.
      if (!origin || allowedOrigins.has(origin)) {
        return callback(null, true);
      }

      // Not an error: just withhold the CORS headers so the browser blocks it
      return callback(null, false);
    },
    credentials: true,
    exposedHeaders: ["X-Request-Id"],
  };
};
