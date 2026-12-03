import axios from "axios";
import { serverUrl } from "./config";

const api = axios.create({ baseURL: serverUrl, withCredentials: true });
let refreshRequest;

api.interceptors.response.use(undefined, async (error) => {
  const request = error.config;
  if (error.response?.status !== 401 || request?._retried || request?.url?.includes("/api/auth/")) {
    return Promise.reject(error);
  }
  request._retried = true;
  try {
    refreshRequest ||= api.post("/api/auth/refresh").finally(() => { refreshRequest = null; });
    await refreshRequest;
    return api(request);
  } catch (refreshError) {
    return Promise.reject(refreshError);
  }
});

export default api;
