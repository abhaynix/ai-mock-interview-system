// Single source of truth for auth cookie attributes, shared by login, refresh,
// logout and the deactivated-user path so that a cookie set in one place can
// always be cleared in another (browsers only clear a cookie when path/domain
// and attributes match).
//
// Evaluated per call, not at import time: .env is loaded after some modules
// are imported, and a stale NODE_ENV would silently drop the Secure flag.

const SAME_SITE_VALUES = ["lax", "strict", "none"];
const DAY_MS = 24 * 60 * 60 * 1000;

export const getCookieOptions = (env = process.env) => {
  const isProd = env.NODE_ENV === "production";

  // Production defaults to "none" because the SPA and the API are normally on
  // different origins. Set COOKIE_SAME_SITE=lax (or strict) when both are
  // served from the same site.
  const override = (env.COOKIE_SAME_SITE || "").trim().toLowerCase();
  const sameSite = SAME_SITE_VALUES.includes(override)
    ? override
    : isProd
      ? "none"
      : "lax";

  return {
    httpOnly: true,
    // Browsers reject SameSite=None cookies that are not Secure
    secure: isProd || sameSite === "none",
    sameSite,
    path: "/",
  };
};

export const getAccessCookieOptions = (env = process.env) => ({
  ...getCookieOptions(env),
  maxAge: 15 * 60 * 1000, // 15 minutes (aligned with access token TTL)
});

export const getTokenCookieOptions = (env = process.env) => ({
  ...getCookieOptions(env),
  maxAge: 7 * DAY_MS,
});

export const getRefreshCookieOptions = (env = process.env) => ({
  ...getCookieOptions(env),
  maxAge: 30 * DAY_MS,
});

export const COOKIE_OPTIONS = getCookieOptions();
export const ACCESS_COOKIE_OPTIONS = getAccessCookieOptions();
export const REFRESH_COOKIE_OPTIONS = getRefreshCookieOptions();
