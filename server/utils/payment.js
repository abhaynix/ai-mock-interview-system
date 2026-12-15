import crypto from "node:crypto";

/**
 * Fixed server-side credit pack catalog.
 * Prices and credit amounts are NEVER accepted from the client.
 */
export const CREDIT_PACKS = Object.freeze({
  starter: Object.freeze({
    id: "starter",
    name: "Starter Pack",
    credits: 100,
    amountPaise: 9900,
    amountInr: 99,
    currency: "INR",
    description: "2 full AI mock interview sessions (50 credits each)",
    highlight: false,
  }),
  pro: Object.freeze({
    id: "pro",
    name: "Pro Pack",
    credits: 300,
    amountPaise: 24900,
    amountInr: 249,
    currency: "INR",
    description: "6 full AI mock interview sessions — save 16% per interview",
    highlight: true,
  }),
  power: Object.freeze({
    id: "power",
    name: "Power Pack",
    credits: 700,
    amountPaise: 49900,
    amountInr: 499,
    currency: "INR",
    description: "14 full AI mock interview sessions — best value for active prep",
    highlight: false,
  }),
});

const PLACEHOLDER_PATTERN = /^(your[-_]|change[-_]?me|replace[-_]?me|placeholder|<)/i;

function readNonPlaceholderEnv(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed || PLACEHOLDER_PATTERN.test(trimmed)) return "";
  return trimmed;
}

export function getCreditPack(packId) {
  if (typeof packId !== "string") return null;
  const key = packId.trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(CREDIT_PACKS, key)) {
    return null;
  }
  return CREDIT_PACKS[key];
}

export function listCreditPacks() {
  return Object.values(CREDIT_PACKS);
}

export function getRazorpayConfig(env = process.env) {
  const keyId = readNonPlaceholderEnv(env.RAZORPAY_KEY_ID);
  const keySecret = readNonPlaceholderEnv(env.RAZORPAY_KEY_SECRET);
  const webhookSecret = readNonPlaceholderEnv(env.RAZORPAY_WEBHOOK_SECRET);

  return {
    keyId,
    keySecret,
    webhookSecret,
    isCheckoutConfigured: Boolean(keyId && keySecret),
    isWebhookConfigured: Boolean(webhookSecret),
  };
}

function timingSafeHexEqual(expectedHex, receivedHex) {
  if (typeof expectedHex !== "string" || typeof receivedHex !== "string") {
    return false;
  }
  const normalizedReceived = receivedHex.trim().toLowerCase();
  const normalizedExpected = expectedHex.toLowerCase();

  if (!/^[0-9a-f]+$/.test(normalizedReceived)) {
    return false;
  }

  const expectedBuf = Buffer.from(normalizedExpected, "utf8");
  const receivedBuf = Buffer.from(normalizedReceived, "utf8");

  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

export function computeCheckoutSignature(orderId, paymentId, secret) {
  return crypto
    .createHmac("sha256", secret)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");
}

export function verifyCheckoutSignature({ orderId, paymentId, signature, secret }) {
  if (
    typeof orderId !== "string" ||
    !orderId.trim() ||
    typeof paymentId !== "string" ||
    !paymentId.trim() ||
    typeof signature !== "string" ||
    !signature.trim() ||
    typeof secret !== "string" ||
    !secret.trim()
  ) {
    return false;
  }
  const expected = computeCheckoutSignature(orderId.trim(), paymentId.trim(), secret);
  return timingSafeHexEqual(expected, signature);
}

export function computeWebhookSignature(rawBody, webhookSecret) {
  return crypto.createHmac("sha256", webhookSecret).update(rawBody).digest("hex");
}

export function verifyWebhookSignature({ rawBody, signature, webhookSecret }) {
  if (
    (!Buffer.isBuffer(rawBody) && typeof rawBody !== "string") ||
    rawBody.length === 0 ||
    typeof signature !== "string" ||
    !signature.trim() ||
    typeof webhookSecret !== "string" ||
    !webhookSecret.trim()
  ) {
    return false;
  }
  const expected = computeWebhookSignature(rawBody, webhookSecret);
  return timingSafeHexEqual(expected, signature);
}
