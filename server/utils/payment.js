import crypto from "node:crypto";

/**
 * Fixed server-side credit pack catalog.
 * Prices and credit amounts are NEVER accepted from the client.
 */
export const CREDIT_PACKS = Object.freeze({
  starter_19: Object.freeze({
    id: "starter_19",
    name: "Starter Pack",
    credits: 100,
    amountPaise: 1900,
    amountInr: 19,
    currency: "INR",
    interviews: 2,
    description: "2 full AI mock interview sessions (50 credits each)",
    badge: null,
    highlight: false,
  }),
  standard_29: Object.freeze({
    id: "standard_29",
    name: "Standard Pack",
    credits: 200,
    amountPaise: 2900,
    amountInr: 29,
    currency: "INR",
    interviews: 4,
    description: "4 full AI mock interview sessions — great for weekly prep",
    badge: "Most Popular",
    highlight: true,
  }),
  pro_39: Object.freeze({
    id: "pro_39",
    name: "Pro Pack",
    credits: 350,
    amountPaise: 3900,
    amountInr: 39,
    currency: "INR",
    interviews: 7,
    description: "7 full AI mock interview sessions — lowest cost per interview",
    badge: "Best Value",
    highlight: false,
  }),
});

/**
 * Display labels for legacy pack IDs so older rows in payment history remain readable.
 * Never used for ordering or price calculation.
 */
const LEGACY_PACK_NAMES = Object.freeze({
  starter: "Starter Pack",
  pro: "Pro Pack",
  power: "Power Pack",
});

export const PAYMENT_EVENTS = Object.freeze({
  INITIATED: "payment_initiated",
  ORDER_CREATED: "payment_order_created",
  CHECKOUT_OPENED: "payment_checkout_opened",
  WEBHOOK_VERIFIED: "payment_webhook_verified",
  SUCCEEDED: "payment_succeeded",
  FAILED: "payment_failed",
  CANCELLED: "payment_cancelled",
});

const PLACEHOLDER_PATTERN = /^(your[-_]|change[-_]?me|replace[-_]?me|placeholder|<)/i;
const MAX_ERROR_CODE_LEN = 80;
const MAX_ERROR_REASON_LEN = 300;

function readNonPlaceholderEnv(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed || PLACEHOLDER_PATTERN.test(trimmed)) return "";
  return trimmed;
}

export function sanitizeErrorText(value, maxLen = MAX_ERROR_REASON_LEN) {
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  // Redact long digit sequences (card numbers) or UPI handles if ever echoed in an error string.
  const redacted = cleaned
    .replace(/\b(?:\d[ -]?){12,19}\b/g, "[redacted]")
    .replace(/\b[\w.-]+@[\w.-]+\b/g, "[redacted]");
  return redacted.slice(0, maxLen);
}

export function getCreditPack(packId) {
  if (typeof packId !== "string") return null;
  const key = packId.trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(CREDIT_PACKS, key)) {
    return null;
  }
  return CREDIT_PACKS[key];
}

export function getPackDisplayName(packId, storedName = null) {
  if (typeof storedName === "string" && storedName.trim()) {
    return storedName.trim();
  }
  const active = getCreditPack(packId);
  if (active) return active.name;
  const key = typeof packId === "string" ? packId.trim().toLowerCase() : "";
  if (Object.prototype.hasOwnProperty.call(LEGACY_PACK_NAMES, key)) {
    return LEGACY_PACK_NAMES[key];
  }
  return packId || "Credit Pack";
}

export function listCreditPacks() {
  return Object.values(CREDIT_PACKS);
}

/**
 * Builds the standardized, secret-free payment lifecycle event payload stored
 * in PostgreSQL and emitted to structured logs.
 */
export function buildPaymentEventPayload({
  event,
  userId,
  packId,
  packName,
  amountPaise,
  amountInr,
  currency = "INR",
  creditsAdded = 0,
  razorpayOrderId = null,
  razorpayPaymentId = null,
  status,
  errorCode = null,
  errorReason = null,
  timestamp = new Date().toISOString(),
}) {
  const safeAmountPaise = Number.isFinite(Number(amountPaise)) ? Math.round(Number(amountPaise)) : 0;
  const safeAmountInr = Number.isFinite(Number(amountInr))
    ? Math.round(Number(amountInr))
    : Math.round(safeAmountPaise / 100);

  return {
    event,
    user_id: userId,
    pack_id: packId,
    pack_name: getPackDisplayName(packId, packName),
    amount_inr: safeAmountInr,
    amount_paise: safeAmountPaise,
    currency,
    credits_added: Number.isFinite(Number(creditsAdded)) ? Math.round(Number(creditsAdded)) : 0,
    razorpay_order_id: razorpayOrderId || null,
    razorpay_payment_id: razorpayPaymentId || null,
    status,
    error_code: sanitizeErrorText(errorCode, MAX_ERROR_CODE_LEN),
    error_reason: sanitizeErrorText(errorReason, MAX_ERROR_REASON_LEN),
    timestamp,
  };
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
