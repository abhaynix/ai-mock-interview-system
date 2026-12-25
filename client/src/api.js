import axios from "axios";
import { serverUrl } from "./config";

const api = axios.create({ baseURL: serverUrl, withCredentials: true });
const MUTATING_METHODS = new Set(["post", "put", "patch", "delete"]);
const AUTH_SESSION_MUTATING_PATHS = [
  "/api/auth/google",
  "/api/auth/demo",
  "/api/auth/refresh",
  "/api/auth/logout",
];

let csrfToken = null;
let csrfPromise = null;
let refreshRequest = null;

export function ensureCsrfToken(forceRefresh = false) {
  if (!forceRefresh && csrfToken) {
    return Promise.resolve(csrfToken);
  }
  if (forceRefresh || !csrfPromise) {
    csrfPromise = api
      .get("/api/csrf-token", { timeout: 15_000 })
      .then(({ data }) => {
        csrfToken = data?.csrfToken || null;
        return csrfToken;
      })
      .finally(() => {
        csrfPromise = null;
      });
  }
  return csrfPromise;
}

api.interceptors.request.use(async (config) => {
  const method = (config.method || "get").toLowerCase();
  if (MUTATING_METHODS.has(method) && !config.headers?.["x-csrf-token"]) {
    const token = await ensureCsrfToken();
    if (token) {
      config.headers = config.headers || {};
      config.headers["x-csrf-token"] = token;
    }
  }
  return config;
});

api.interceptors.response.use(
  (response) => {
    const url = response.config?.url || "";
    if (AUTH_SESSION_MUTATING_PATHS.some((path) => url.includes(path))) {
      csrfToken = null;
    }
    return response;
  },
  async (error) => {
    const request = error.config;
    const status = error.response?.status;
    const method = (request?.method || "get").toLowerCase();

    if (
      status === 403 &&
      request &&
      !request._csrfRetried &&
      MUTATING_METHODS.has(method) &&
      /csrf/i.test(error.response?.data?.message || "")
    ) {
      request._csrfRetried = true;
      const token = await ensureCsrfToken(true);
      if (token) {
        request.headers = request.headers || {};
        request.headers["x-csrf-token"] = token;
        return api(request);
      }
    }

    if (status !== 401 || request?._retried || request?.url?.includes("/api/auth/")) {
      return Promise.reject(error);
    }

    request._retried = true;
    try {
      refreshRequest ||= api.post("/api/auth/refresh").finally(() => {
        refreshRequest = null;
      });
      await refreshRequest;
      return api(request);
    } catch (refreshError) {
      return Promise.reject(refreshError);
    }
  },
);

export default api;
