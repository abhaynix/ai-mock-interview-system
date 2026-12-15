import prisma from "../config/prisma.js";
import logger from "../config/logger.js";

const isAdmin = async (req, res, next) => {
  try {
    if (!req.userId) {
      return res.status(403).json({ message: "Admin access required." });
    }

    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { id: true, role: true, isActive: true },
    });

    if (!user || user.isActive === false || (user.role !== "admin" && user.role !== "superadmin")) {
      return res.status(403).json({ message: "Admin access required." });
    }

    req.adminUser = user;
    return next();
  } catch (error) {
    logger.error({ err: error, userId: req.userId }, "isAdmin check failed");
    return res.status(500).json({ message: "Internal server error." });
  }
};

export default isAdmin;
