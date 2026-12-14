import crypto from "node:crypto";

export const DEFAULT_INITIAL_CREDITS = 100;
export const REFERRAL_BONUS_CREDITS = 200;
export const REFERRAL_CODE_LENGTH = 8;

// 32-character unambiguous alphanumeric alphabet (256 % 32 === 0 -> zero modulo bias)
const REFERRAL_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const REFERRAL_CODE_PATTERN = /^[A-Za-z0-9]{4,32}$/;

/**
 * Normalizes and validates an untrusted referral code string.
 * Returns the trimmed code when valid, or null otherwise.
 */
export function normalizeReferralCode(rawCode) {
  if (typeof rawCode !== "string") return null;
  const trimmed = rawCode.trim();
  if (!REFERRAL_CODE_PATTERN.test(trimmed)) return null;
  return trimmed;
}

/**
 * Generates a cryptographically secure, URL-safe alphanumeric referral code.
 */
export function generateReferralCode(length = REFERRAL_CODE_LENGTH) {
  const bytes = crypto.randomBytes(length);
  let code = "";
  for (let i = 0; i < length; i++) {
    code += REFERRAL_ALPHABET[bytes[i] & 31];
  }
  return code;
}

/**
 * Returns true if the referrer email matches the candidate signup email.
 */
export function isSelfReferral(referrerEmail, candidateEmail) {
  if (typeof referrerEmail !== "string" || typeof candidateEmail !== "string") {
    return false;
  }
  return referrerEmail.trim().toLowerCase() === candidateEmail.trim().toLowerCase();
}
