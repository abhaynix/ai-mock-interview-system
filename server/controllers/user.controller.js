import prisma from "../config/prisma.js";
import logger from "../config/logger.js";
import { getCookieOptions } from "../config/cookies.js";
import { serializeUser } from "./auth.controller.js";

export const getCurrentUser = async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
    });

    if (!user) {
      const cookieOpts = getCookieOptions();
      res.clearCookie("token", cookieOpts);
      res.clearCookie("refreshToken", cookieOpts);
      logger.warn({ userId: req.userId }, "user not found");
      return res.status(401).json({ message: "Authentication required." });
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
      return res.status(401).json({ message: "Authentication required." });
    }

    return res.status(200).json(serializeUser(user));
  } catch (error) {
    logger.error({ err: error }, "get current user failed");
    return res.status(500).json({ message: "Internal server error." });
  }
};
