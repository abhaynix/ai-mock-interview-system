import jwt from "jsonwebtoken";
import crypto from "crypto";

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value) {
  return typeof value === "string" && UUID_REGEX.test(value);
}

export function getAccessSecret() {
  const secret = process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("JWT_ACCESS_SECRET (or JWT_SECRET) environment variable is not configured.");
  }
  return secret;
}

export function getRefreshSecret() {
  const secret = process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("JWT_REFRESH_SECRET (or JWT_SECRET) environment variable is not configured.");
  }
  return secret;
}

export function genToken(userId, role = "user") {
  const jti = crypto.randomUUID();
  return jwt.sign({ userId, role, jti, type: "access" }, getAccessSecret(), {
    expiresIn: "7d",
  });
}

export function genAccessToken(userId, role = "user") {
  const jti = crypto.randomUUID();
  return jwt.sign({ userId, role, jti, type: "access" }, getAccessSecret(), {
    expiresIn: "15m",
  });
}

export function genRefreshToken(userId, role = "user") {
  const jti = crypto.randomUUID();
  return jwt.sign({ userId, role, jti, type: "refresh" }, getRefreshSecret(), {
    expiresIn: "30d",
  });
}

export function verifyAccessToken(token) {
  return jwt.verify(token, getAccessSecret(), { algorithms: ["HS256"] });
}

export function verifyRefreshToken(token) {
  return jwt.verify(token, getRefreshSecret(), { algorithms: ["HS256"] });
}

export function verifyToken(token) {
  try {
    const decoded = verifyAccessToken(token);
    return { valid: true, decoded };
  } catch (error) {
    if (error.name === "TokenExpiredError") {
      return { valid: false, reason: "expired" };
    }
    if (error.name === "JsonWebTokenError") {
      return { valid: false, reason: "invalid" };
    }
    return { valid: false, reason: "error" };
  }
}
