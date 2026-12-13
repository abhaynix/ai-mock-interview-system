import prisma from "../config/prisma.js";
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
      return res.status(401).json({ message: "Authentication required." });
    }

    return res.status(200).json(serializeUser(user));
  } catch (error) {
    console.error("Get current user error:", error.message);
    return res.status(500).json({ message: "Internal server error." });
  }
};
