import { getCookieOptions } from "../config/cookies.js";

/**
 * Returns stateless cookie options for `csurf({ cookie })`, aligned with the
 * app's auth cookie attributes (`SameSite`, `Secure`, `HttpOnly`, `Path`).
 */
export function getCsrfCookieOptions(env = process.env) {
  const isProd = env.NODE_ENV === "production";
  const { sameSite, secure } = getCookieOptions(env);

  return {
    key: isProd ? "__Host-_csrf" : "_csrf",
    httpOnly: true,
    secure,
    sameSite,
    path: "/",
  };
}
