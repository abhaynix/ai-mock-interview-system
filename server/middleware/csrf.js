import { doubleCsrf } from "csrf-csrf";
import { getCookieOptions } from "../config/cookies.js";

const isProd = process.env.NODE_ENV === "production";
const { sameSite, secure } = getCookieOptions(process.env);

export const {
  invalidCsrfTokenError,
  generateCsrfToken,
  doubleCsrfProtection,
} = doubleCsrf({
  getSecret: () =>
    process.env.CSRF_SECRET ||
    process.env.JWT_ACCESS_SECRET ||
    process.env.JWT_SECRET ||
    (isProd ? "" : "dev-csrf-secret"),
  getSessionIdentifier: (req) => req.cookies?.token || "",
  cookieName: isProd ? "__Host-psifi.x-csrf-token" : "x-csrf-token",
  cookieOptions: {
    sameSite,
    secure,
    httpOnly: true,
    path: "/",
  },
  getCsrfTokenFromRequest: (req) => req.headers["x-csrf-token"],
});
