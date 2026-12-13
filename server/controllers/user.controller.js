import logger from "../config/logger.js";
import User from "../models/user.model.js";
import { getCookieOptions } from "../config/cookies.js";

export const getCurrentUser = async (req, res) => {
  try {
    const userId = req.userId;
    // Optimize performance using .lean() for read-only user query
    // Hardened: Do not select out '-isActive' so that we can check if the user is deactivated.
    const user = await User.findById(userId).select('-firebaseUID').lean();
    if (!user) {
      logger.warn({ userId }, "user not found");
      return res.status(401).json({ message: "Authentication required." });
    }

    if (user.isActive === false) {
      res.clearCookie("token", getCookieOptions());
      res.clearCookie("refreshToken", getCookieOptions());
      logger.warn({ userId }, "deactivated user blocked");
      return res.status(401).json({ message: "Authentication required." });
    }

    // Manually serialize id since Mongoose toJSON transform won't run on lean objects
    user.id = user._id.toString();
    delete user.isActive;
    return res.status(200).json(user);
  } catch (error) {
    logger.error({ err: error }, "get current user failed");
    return res.status(500).json({ message: "Internal server error." });
  }
};
