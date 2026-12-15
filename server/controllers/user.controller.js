import prisma from "../config/prisma.js";
import logger from "../config/logger.js";
import { getCookieOptions } from "../config/cookies.js";
import { serializeUser } from "./auth.controller.js";
import { generateReferralCode } from "../utils/referral.js";

const MAX_REFERRAL_GENERATION_ATTEMPTS = 5;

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

    if (user.referralCode) {
      return res.status(200).json({
        referralCode: user.referralCode,
        referralCount: user.referralCount ?? 0,
      });
    }

    for (let attempt = 0; attempt < MAX_REFERRAL_GENERATION_ATTEMPTS; attempt++) {
      const candidate = generateReferralCode();
      try {
        const updated = await prisma.user.updateMany({
          where: { id: user.id, referralCode: null },
          data: { referralCode: candidate },
        });

        if (updated.count === 1) {
          return res.status(200).json({
            referralCode: candidate,
            referralCount: user.referralCount ?? 0,
          });
        }

        const refreshed = await prisma.user.findUnique({
          where: { id: user.id },
          select: { referralCode: true, referralCount: true },
        });
        if (refreshed?.referralCode) {
          return res.status(200).json({
            referralCode: refreshed.referralCode,
            referralCount: refreshed.referralCount ?? 0,
          });
        }
      } catch (err) {
        if (err?.code === "P2002") {
          continue;
        }
        throw err;
      }
    }

    logger.error({ userId: user.id }, "failed to generate unique referral code after retries");
    return res.status(500).json({ message: "Could not generate referral code. Please try again." });
  } catch (error) {
    logger.error({ err: error }, "generate referral code failed");
    return res.status(500).json({ message: "Internal server error." });
  }
};
