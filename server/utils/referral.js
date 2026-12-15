import crypto from "node:crypto";

export const DEFAULT_INITIAL_CREDITS = 100;
export const REFERRAL_BONUS_CREDITS = 200;
export const REFERRAL_CODE_LENGTH = 8;
export const REFERRAL_CODE_TTL_MS = 24 * 60 * 60 * 1000;

export function getReferralCodeExpiryDate(from = new Date()) {
  return new Date(from.getTime() + REFERRAL_CODE_TTL_MS);
}

export function isReferralCodeExpired(expiresAt, now = new Date()) {
  if (!expiresAt) return false;
  return new Date(expiresAt).getTime() <= now.getTime();
}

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

/**
 * Formats a referred user's display name in a privacy-conscious way
 * (e.g. "Rahul Sharma" -> "Rahul S.") without exposing emails or full identities.
 */
export function formatPrivacyName(rawName) {
  if (typeof rawName !== "string") return "Candidate";
  const parts = rawName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "Candidate";
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

/**
 * Ensures the given user has an active (unexpired) unique referralCode persisted in the database.
 */
export async function ensureUserReferralCode(prismaClient, userId, maxAttempts = 5) {
  const now = new Date();
  const existing = await prismaClient.user.findUnique({
    where: { id: userId },
    select: { referralCode: true, referralCodeExpiresAt: true, referralCount: true },
  });
  if (existing?.referralCode && !isReferralCodeExpired(existing.referralCodeExpiresAt, now)) {
    return {
      referralCode: existing.referralCode,
      referralCodeExpiresAt: existing.referralCodeExpiresAt ?? null,
    };
  }

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const candidate = generateReferralCode();
    const expiresAt = getReferralCodeExpiryDate(new Date());
    try {
      const updated = await prismaClient.user.updateMany({
        where: {
          id: userId,
          OR: [
            { referralCode: null },
            { referralCodeExpiresAt: { lte: now } },
          ],
        },
        data: { referralCode: candidate, referralCodeExpiresAt: expiresAt },
      });
      if (updated.count === 1) {
        return { referralCode: candidate, referralCodeExpiresAt: expiresAt };
      }
      const refreshed = await prismaClient.user.findUnique({
        where: { id: userId },
        select: { referralCode: true, referralCodeExpiresAt: true },
      });
      if (refreshed?.referralCode && !isReferralCodeExpired(refreshed.referralCodeExpiresAt, now)) {
        return {
          referralCode: refreshed.referralCode,
          referralCodeExpiresAt: refreshed.referralCodeExpiresAt ?? null,
        };
      }
    } catch (err) {
      if (err?.code === "P2002") {
        continue;
      }
      throw err;
    }
  }

  throw new Error("Could not generate unique referral code.");
}
