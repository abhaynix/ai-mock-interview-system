import crypto from "crypto";
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import prisma from "../config/prisma.js";
import {
  genAccessToken,
  genRefreshToken,
  isValidUuid,
  verifyRefreshToken,
} from "../config/token.js";
import {
  getCookieOptions,
  getAccessCookieOptions,
  getRefreshCookieOptions,
} from "../config/cookies.js";
import {
  DEFAULT_INITIAL_CREDITS,
  REFERRAL_BONUS_CREDITS,
  generateReferralCode,
  getReferralCodeExpiryDate,
  isReferralCodeExpired,
  isSelfReferral,
  normalizeReferralCode,
} from "../utils/referral.js";
import { computeProfileCompleteness, serializeProfile } from "../utils/profile.js";
import { clearPresence } from "../services/presence.service.js";

const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function resolveConfiguredAdminEmails() {
  if (typeof process.env.ADMIN_EMAILS === "string" && process.env.ADMIN_EMAILS.trim()) {
    return process.env.ADMIN_EMAILS;
  }
  if (
    typeof process.env.DEFAULT_ADMIN_EMAILS === "string" &&
    process.env.DEFAULT_ADMIN_EMAILS.trim()
  ) {
    return process.env.DEFAULT_ADMIN_EMAILS;
  }
  return "";
}

export function getAdminEmailSet(raw = resolveConfiguredAdminEmails()) {
  const source = typeof raw === "string" ? raw : "";
  return new Set(
    source
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function isAdminEmail(email, raw = resolveConfiguredAdminEmails()) {
  if (typeof email !== "string") return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  return getAdminEmailSet(raw).has(normalized);
}

function getAdminAuth() {
  if (!getApps().length) {
    const projectId = process.env.FIREBASE_PROJECT_ID;
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
    if (!projectId || !clientEmail || !privateKey) {
      throw new Error("Firebase Admin SDK is not configured.");
    }
    initializeApp({
      credential: cert({ projectId, clientEmail, privateKey }),
    });
  }
  return getAuth();
}

const hashToken = (token) =>
  crypto.createHash("sha256").update(token).digest("hex");

export function serializeUser(user) {
  if (!user) return null;
  const codeExpired = user.referralCode
    ? isReferralCodeExpired(user.referralCodeExpiresAt)
    : false;
  const profile = serializeProfile(user);
  return {
    id: user.id,
    _id: user.id,
    name: user.name,
    email: user.email,
    picture: user.profileImage || "",
    profileImage: user.profileImage || "",
    credits: user.credits,
    role: user.role,
    referralCode: codeExpired ? null : (user.referralCode ?? null),
    referralCodeExpiresAt: codeExpired ? null : (user.referralCodeExpiresAt ?? null),
    referralCount: user.referralCount ?? 0,
    profile,
    profileCompleteness: computeProfileCompleteness(profile),
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

function clearAuthCookies(res) {
  const cookieOpts = getCookieOptions();
  res.clearCookie("token", cookieOpts);
  res.clearCookie("refreshToken", cookieOpts);
  res.clearCookie("deviceId", cookieOpts);
}

export const googleAuth = async (req, res) => {
  try {
    const { idToken, referralCode: rawReferralCode } = req.body || {};

    if (typeof idToken !== "string" || !idToken.trim()) {
      return res.status(401).json({ message: "Authentication failed." });
    }

    let adminAuth;
    try {
      adminAuth = getAdminAuth();
    } catch (configErr) {
      console.error("Firebase Admin config error:", configErr.message);
      return res.status(503).json({ message: "Authentication service is not configured." });
    }

    let decodedToken;
    try {
      decodedToken = await adminAuth.verifyIdToken(idToken.trim());
    } catch {
      return res.status(401).json({ message: "Authentication failed." });
    }

    const {
      email: rawEmail,
      email_verified,
      uid: firebaseUid,
      name: firebaseName,
      picture: firebasePicture,
    } = decodedToken;

    const email = typeof rawEmail === "string" ? rawEmail.toLowerCase().trim() : "";

    if (!email || email_verified === false || !email_verified) {
      return res.status(401).json({ message: "Authentication failed." });
    }

    const shouldBeAdmin = isAdminEmail(email);

    let user = await prisma.user.findFirst({
      where: {
        OR: [
          ...(firebaseUid ? [{ firebaseUid }] : []),
          { email },
        ],
      },
    });

    let referralBonusGranted = false;

    if (!user) {
      const normalizedReferralCode = normalizeReferralCode(rawReferralCode);

      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          const now = new Date();
          const ownReferralCode = generateReferralCode();
          const ownReferralCodeExpiresAt = getReferralCodeExpiryDate(now);
          referralBonusGranted = false;

          user = await prisma.$transaction(async (tx) => {
            let validReferrer = null;
            if (normalizedReferralCode) {
              const referrer = await tx.user.findFirst({
                where: {
                  referralCode: { equals: normalizedReferralCode, mode: "insensitive" },
                  isActive: { not: false },
                  OR: [
                    { referralCodeExpiresAt: null },
                    { referralCodeExpiresAt: { gt: now } },
                  ],
                },
                select: { id: true, email: true, referralCode: true },
              });

              if (referrer && !isSelfReferral(referrer.email, email)) {
                validReferrer = referrer;
              }
            }

            let created = await tx.user.create({
              data: {
                name: firebaseName || email.split("@")[0],
                email,
                profileImage: firebasePicture || "",
                firebaseUid: firebaseUid || null,
                role: shouldBeAdmin ? "admin" : "user",
                credits: DEFAULT_INITIAL_CREDITS,
                referralCode: ownReferralCode,
                referralCodeExpiresAt: ownReferralCodeExpiresAt,
                referredById: null,
                lastLoginAt: now,
                lastActiveAt: now,
              },
            });

            await tx.creditTransaction.create({
              data: {
                userId: created.id,
                amount: DEFAULT_INITIAL_CREDITS,
                transactionType: "initial_grant",
                description: "Welcome credit grant",
                idempotencyKey: `initial-grant:${created.id}`,
              },
            });

            if (validReferrer) {
              const consumed = await tx.user.updateMany({
                where: {
                  id: validReferrer.id,
                  referralCode: validReferrer.referralCode,
                  isActive: { not: false },
                  OR: [
                    { referralCodeExpiresAt: null },
                    { referralCodeExpiresAt: { gt: now } },
                  ],
                },
                data: {
                  referralCode: null,
                  referralCodeExpiresAt: null,
                  referralCount: { increment: 1 },
                  credits: { increment: REFERRAL_BONUS_CREDITS },
                },
              });

              if (consumed.count === 1) {
                created = await tx.user.update({
                  where: { id: created.id },
                  data: {
                    credits: { increment: REFERRAL_BONUS_CREDITS },
                    referredById: validReferrer.id,
                  },
                });

                const referralRecord = await tx.referral.create({
                  data: {
                    referrerUserId: validReferrer.id,
                    referredUserId: created.id,
                    referralCodeUsed: validReferrer.referralCode || normalizedReferralCode,
                    status: "completed",
                    rewardCredits: REFERRAL_BONUS_CREDITS,
                  },
                });

                await tx.creditTransaction.create({
                  data: {
                    userId: created.id,
                    referralId: referralRecord.id,
                    amount: REFERRAL_BONUS_CREDITS,
                    transactionType: "referral_bonus",
                    description: "Referral signup bonus",
                    idempotencyKey: `referral-bonus:${created.id}`,
                  },
                });

                await tx.creditTransaction.create({
                  data: {
                    userId: validReferrer.id,
                    referralId: referralRecord.id,
                    amount: REFERRAL_BONUS_CREDITS,
                    transactionType: "referral_bonus",
                    description: "Referral reward for inviting a new user",
                    idempotencyKey: `referrer-bonus:${validReferrer.id}:${created.id}`,
                  },
                });

                referralBonusGranted = true;
              }
            }

            return created;
          });
          break;
        } catch (err) {
          const target = String(err?.meta?.target || "");
          if (err?.code === "P2002" && target.includes("referral_code") && attempt < 4) {
            continue;
          }
          throw err;
        }
      }
    } else {
      if (user.isActive === false) {
        return res.status(403).json({ message: "This account has been deactivated." });
      }

      const now = new Date();
      const updateData = { lastLoginAt: now, lastActiveAt: now };
      if (firebaseName && firebaseName !== user.name) updateData.name = firebaseName;
      if (firebasePicture && firebasePicture !== user.profileImage) {
        updateData.profileImage = firebasePicture;
      }
      if (firebaseUid && firebaseUid !== user.firebaseUid) {
        updateData.firebaseUid = firebaseUid;
      }
      if (shouldBeAdmin && user.role !== "admin" && user.role !== "superadmin") {
        updateData.role = "admin";
      }

      user = await prisma.user.update({
        where: { id: user.id },
        data: updateData,
      });
    }

    const accessToken = genAccessToken(user.id, user.role);
    const refreshToken = genRefreshToken(user.id, user.role);

    await prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      },
    });

    res.cookie("token", accessToken, getAccessCookieOptions());
    res.cookie("refreshToken", refreshToken, getRefreshCookieOptions());

    return res.status(200).json({
      ...serializeUser(user),
      referralBonusGranted,
    });
  } catch (error) {
    console.error("Google auth error:", error.message);
    return res.status(500).json({ message: "Authentication failed." });
  }
};

export const demoAuth = async (_req, res) => {
  try {
    const isReal = (v) =>
      typeof v === "string" &&
      v.trim().length > 0 &&
      !/^(your[-_]|change[-_]?me|replace[-_]?me|placeholder|<)|your-project/i.test(v.trim());
    const firebaseConfigured = Boolean(
      isReal(process.env.FIREBASE_PROJECT_ID) &&
        isReal(process.env.FIREBASE_CLIENT_EMAIL) &&
        isReal(process.env.FIREBASE_PRIVATE_KEY),
    );
    if (firebaseConfigured && process.env.NODE_ENV === "production") {
      return res.status(403).json({ message: "Demo sign-in is disabled." });
    }

    const demoEmail = "demo@prepwise.ai";
    let user = await prisma.user.findFirst({ where: { email: demoEmail } });

    if (!user) {
      user = await prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            name: "Alex Rivera",
            email: demoEmail,
            profileImage: "",
            credits: 150,
            referralCode: generateReferralCode(),
            referralCodeExpiresAt: getReferralCodeExpiryDate(),
            lastLoginAt: new Date(),
          },
        });
        await tx.creditTransaction.create({
          data: {
            userId: created.id,
            amount: 150,
            transactionType: "initial_grant",
            description: "Welcome credit grant",
            idempotencyKey: `initial-grant:${created.id}`,
          },
        });
        return created;
      });
    } else {
      user = await prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      });
    }

    const accessToken = genAccessToken(user.id, user.role);
    const refreshToken = genRefreshToken(user.id, user.role);

    await prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      },
    });

    res.cookie("token", accessToken, getAccessCookieOptions());
    res.cookie("refreshToken", refreshToken, getRefreshCookieOptions());

    return res.status(200).json(serializeUser(user));
  } catch (error) {
    console.error("Demo auth error:", error.message);
    return res.status(500).json({ message: "Demo sign-in failed." });
  }
};

export const logOut = async (req, res) => {
  try {
    const refreshToken = req.cookies?.refreshToken;
    let userId = req.userId;

    if (refreshToken) {
      await prisma.refreshToken.updateMany({
        where: { tokenHash: hashToken(refreshToken), revokedAt: null },
        data: { revokedAt: new Date() },
      });

      if (!userId) {
        try {
          const decoded = verifyRefreshToken(refreshToken);
          if (isValidUuid(decoded.userId)) {
            userId = decoded.userId;
          }
        } catch {
          // Expired/invalid cookie is still cleared below
        }
      }
    }

    if (userId && isValidUuid(userId)) {
      await prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await clearPresence(userId);
    }

    clearAuthCookies(res);
    return res.status(200).json({ message: "Logged out successfully." });
  } catch (error) {
    console.error("Logout error:", error.message);
    return res.status(500).json({ message: "Logout failed." });
  }
};

export const getSession = async (req, res) => {
  try {
    if (req.userId) {
      const user = await prisma.user.findUnique({
        where: { id: req.userId },
      });

      if (user && user.isActive !== false) {
        return res.status(200).json({
          authenticated: true,
          canRefresh: false,
          user: serializeUser(user),
        });
      }

      if (user) {
        await prisma.refreshToken.updateMany({
          where: { userId: user.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      clearAuthCookies(res);
      return res.status(200).json({
        authenticated: false,
        canRefresh: false,
        user: null,
      });
    }

    return res.status(200).json({
      authenticated: false,
      canRefresh: Boolean(req.cookies?.refreshToken),
      user: null,
    });
  } catch (error) {
    console.error("Get session error:", error.message);
    return res.status(500).json({ message: "Failed to check session." });
  }
};

export const getMe = async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
    });

    if (!user || user.isActive === false) {
      if (user) {
        await prisma.refreshToken.updateMany({
          where: { userId: user.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      clearAuthCookies(res);
      return res.status(401).json({ message: "Authentication required." });
    }

    return res.status(200).json(serializeUser(user));
  } catch (error) {
    console.error("Get me error:", error.message);
    return res.status(500).json({ message: "Failed to get current user." });
  }
};

export const refreshAuth = async (req, res) => {
  try {
    const refreshToken = req.cookies?.refreshToken;
    if (!refreshToken || typeof refreshToken !== "string") {
      return res.status(401).json({ message: "Authentication required." });
    }

    let decoded;
    try {
      decoded = verifyRefreshToken(refreshToken);
    } catch {
      clearAuthCookies(res);
      return res.status(401).json({ message: "Authentication required." });
    }

    if (decoded.type !== "refresh" || !isValidUuid(decoded.userId)) {
      clearAuthCookies(res);
      return res.status(401).json({ message: "Authentication required." });
    }

    const currentHash = hashToken(refreshToken);
    const now = new Date();

    const tokenRecord = await prisma.refreshToken.findUnique({
      where: { tokenHash: currentHash },
      include: { user: true },
    });

    if (
      !tokenRecord ||
      tokenRecord.revokedAt !== null ||
      tokenRecord.expiresAt <= now ||
      !tokenRecord.user ||
      tokenRecord.user.isActive === false
    ) {
      await prisma.refreshToken.updateMany({
        where: { userId: decoded.userId, revokedAt: null },
        data: { revokedAt: now },
      });
      clearAuthCookies(res);
      return res.status(401).json({ message: "Authentication required." });
    }

    const newAccessToken = genAccessToken(tokenRecord.user.id, tokenRecord.user.role);
    const newRefreshToken = genRefreshToken(tokenRecord.user.id, tokenRecord.user.role);

    const rotated = await prisma.$transaction(async (tx) => {
      const revoked = await tx.refreshToken.updateMany({
        where: { id: tokenRecord.id, revokedAt: null },
        data: { revokedAt: now },
      });
      if (revoked.count === 0) {
        return false;
      }
      await tx.refreshToken.create({
        data: {
          userId: tokenRecord.user.id,
          tokenHash: hashToken(newRefreshToken),
          expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
        },
      });
      return true;
    });

    if (!rotated) {
      await prisma.refreshToken.updateMany({
        where: { userId: tokenRecord.user.id, revokedAt: null },
        data: { revokedAt: now },
      });
      clearAuthCookies(res);
      return res.status(401).json({ message: "Authentication required." });
    }

    res.cookie("token", newAccessToken, getAccessCookieOptions());
    res.cookie("refreshToken", newRefreshToken, getRefreshCookieOptions());

    return res.status(200).json(serializeUser(tokenRecord.user));
  } catch (error) {
    console.error("Refresh auth error:", error.message);
    return res.status(500).json({ message: "Failed to refresh session." });
  }
};
