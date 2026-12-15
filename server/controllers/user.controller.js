import prisma from "../config/prisma.js";
import logger from "../config/logger.js";
import { getCookieOptions } from "../config/cookies.js";
import { serializeUser } from "./auth.controller.js";
import {
  REFERRAL_BONUS_CREDITS,
  ensureUserReferralCode,
  formatPrivacyName,
  isReferralCodeExpired,
} from "../utils/referral.js";

async function findActiveAuthenticatedUser(req, res) {
  const user = await prisma.user.findUnique({
    where: { id: req.userId },
  });

  if (!user) {
    const cookieOpts = getCookieOptions();
    res.clearCookie("token", cookieOpts);
    res.clearCookie("refreshToken", cookieOpts);
    logger.warn({ userId: req.userId }, "user not found");
    res.status(401).json({ message: "Authentication required." });
    return null;
  }

  if (user.isActive === false) {
    await prisma.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    const cookieOpts = getCookieOptions();
    res.clearCookie("token", cookieOpts);
    res.clearCookie("refreshToken", cookieOpts);
    logger.warn({ userId: user.id }, "deactivated user blocked");
    res.status(401).json({ message: "Authentication required." });
    return null;
  }

  return user;
}

export const getCurrentUser = async (req, res) => {
  try {
    const user = await findActiveAuthenticatedUser(req, res);
    if (!user) return;

    return res.status(200).json(serializeUser(user));
  } catch (error) {
    logger.error({ err: error }, "get current user failed");
    return res.status(500).json({ message: "Internal server error." });
  }
};

export const generateOrGetReferralCode = async (req, res) => {
  try {
    const user = await findActiveAuthenticatedUser(req, res);
    if (!user) return;

    const { referralCode, referralCodeExpiresAt } = await ensureUserReferralCode(prisma, user.id);
    return res.status(200).json({
      referralCode,
      referralCodeExpiresAt,
      referralCount: user.referralCount ?? 0,
    });
  } catch (error) {
    logger.error({ err: error }, "generate referral code failed");
    return res.status(500).json({ message: "Internal server error." });
  }
};

export const getReferralDashboard = async (req, res) => {
  try {
    const user = await findActiveAuthenticatedUser(req, res);
    if (!user) return;

    const now = new Date();
    let activeCode = user.referralCode ?? null;
    let activeExpiresAt = user.referralCodeExpiresAt ?? null;

    if (activeCode && isReferralCodeExpired(activeExpiresAt, now)) {
      await prisma.user.updateMany({
        where: { id: user.id, referralCode: activeCode },
        data: { referralCode: null, referralCodeExpiresAt: null },
      });
      activeCode = null;
      activeExpiresAt = null;
    }

    const referralRecords = await prisma.referral.findMany({
      where: { referrerUserId: user.id },
      orderBy: { registeredAt: "desc" },
      include: {
        referredUser: {
          select: { name: true },
        },
      },
    });

    const referrals = referralRecords.map((item) => ({
      id: item.id,
      referredUserName: formatPrivacyName(item.referredUser?.name),
      status: item.status,
      rewardEarned: item.rewardCredits ?? REFERRAL_BONUS_CREDITS,
      registeredAt: item.registeredAt,
      rewardProcessedAt: item.rewardProcessedAt,
    }));

    const totalReferrals = referrals.length;
    const totalCreditsEarned = referrals.reduce((sum, item) => sum + item.rewardEarned, 0);

    return res.status(200).json({
      referralCode: activeCode,
      referralCodeExpiresAt: activeExpiresAt,
      referralCount: Math.max(user.referralCount ?? 0, totalReferrals),
      totalReferrals,
      totalCreditsEarned,
      credits: user.credits,
      rewardPerReferral: REFERRAL_BONUS_CREDITS,
      referrals,
    });
  } catch (error) {
    logger.error({ err: error }, "get referral dashboard failed");
    return res.status(500).json({ message: "Internal server error." });
  }
};
