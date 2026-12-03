import { isValidUuid, verifyAccessToken } from "../config/token.js";

const isAuth = async (req, res, next) => {
  try {
    const token = req.cookies?.token;
    if (!token) {
      return res.status(401).json({ message: "Unauthorized access." });
    }

    let decoded;
    try {
      decoded = verifyAccessToken(token);
    } catch {
      return res.status(401).json({ message: "Unauthorized access." });
    }

    if (decoded.type && decoded.type !== "access") {
      return res.status(401).json({ message: "Unauthorized access." });
    }

    if (!isValidUuid(decoded.userId)) {
      return res.status(401).json({ message: "Unauthorized access." });
    }

    req.userId = decoded.userId;
    req.userRole = decoded.role;
    req.token = token;
    next();
  } catch {
    return res.status(401).json({ message: "Unauthorized access." });
  }
};

export const optionalAuth = async (req, res, next) => {
  const token = req.cookies?.token;
  if (token) {
    try {
      const decoded = verifyAccessToken(token);
      if ((!decoded.type || decoded.type === "access") && isValidUuid(decoded.userId)) {
        req.userId = decoded.userId;
        req.userRole = decoded.role;
        req.token = token;
      }
    } catch {
      // Invalid / expired token — continue without binding user
    }
  }
  next();
};

export default isAuth;
