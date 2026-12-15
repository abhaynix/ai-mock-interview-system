export const REFERRAL_STORAGE_KEY = "referralCode";

const REFERRAL_CODE_PATTERN = /^[A-Za-z0-9]{4,32}$/;

export function sanitizeReferralCode(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!REFERRAL_CODE_PATTERN.test(trimmed)) return null;
  return trimmed;
}

export function captureReferralFromSearch(search, storage = typeof window !== "undefined" ? window.localStorage : null) {
  if (typeof search !== "string" || !search) return null;
  const params = new URLSearchParams(search);
  const code = sanitizeReferralCode(params.get("ref"));
  if (!code) return null;

  try {
    storage?.setItem(REFERRAL_STORAGE_KEY, code);
  } catch {
    // Storage unavailable (private browsing / blocked storage)
  }
  return code;
}

export function getStoredReferralCode(storage = typeof window !== "undefined" ? window.localStorage : null) {
  try {
    return sanitizeReferralCode(storage?.getItem(REFERRAL_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function clearStoredReferralCode(storage = typeof window !== "undefined" ? window.localStorage : null) {
  try {
    storage?.removeItem(REFERRAL_STORAGE_KEY);
  } catch {
    // Storage unavailable
  }
}

export function buildReferralUrl(origin, referralCode) {
  const safeCode = sanitizeReferralCode(referralCode);
  if (!origin || !safeCode) return "";
  const normalizedOrigin = String(origin).replace(/\/+$/, "");
  return `${normalizedOrigin}/auth?ref=${encodeURIComponent(safeCode)}`;
}
