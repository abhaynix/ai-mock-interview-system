import test from "node:test";
import assert from "node:assert/strict";
import {
  REFERRAL_STORAGE_KEY,
  buildReferralUrl,
  captureReferralFromSearch,
  classifyReferralError,
  clearStoredReferralCode,
  getStoredReferralCode,
  sanitizeReferralCode,
} from "./referral.js";

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test("sanitizeReferralCode accepts alphanumeric codes and rejects unsafe inputs", () => {
  assert.equal(sanitizeReferralCode("  AB12CD34 "), "AB12CD34");
  assert.equal(sanitizeReferralCode(""), null);
  assert.equal(sanitizeReferralCode("abc"), null);
  assert.equal(sanitizeReferralCode("<script>alert(1)</script>"), null);
  assert.equal(sanitizeReferralCode(null), null);
});

test("captureReferralFromSearch persists valid ?ref query param and ignores invalid ones", () => {
  const storage = createMemoryStorage();
  assert.equal(captureReferralFromSearch("?ref=FRIEND88&foo=bar", storage), "FRIEND88");
  assert.equal(storage.getItem(REFERRAL_STORAGE_KEY), "FRIEND88");
  assert.equal(getStoredReferralCode(storage), "FRIEND88");

  // Invalid query param does not overwrite a valid saved code
  assert.equal(captureReferralFromSearch("?ref=bad!code", storage), null);
  assert.equal(getStoredReferralCode(storage), "FRIEND88");

  clearStoredReferralCode(storage);
  assert.equal(getStoredReferralCode(storage), null);
});

test("buildReferralUrl builds a clean shareable referral URL", () => {
  assert.equal(
    buildReferralUrl("https://prepwise.ai/", "AB12CD34"),
    "https://prepwise.ai/auth?ref=AB12CD34",
  );
  assert.equal(buildReferralUrl("https://prepwise.ai", "bad!"), "");
});

test("classifyReferralError treats 401 as unauthorized and everything else as a retryable error", () => {
  assert.equal(classifyReferralError({ response: { status: 401 } }), "unauthorized");
  assert.equal(classifyReferralError({ response: { status: 500 } }), "error");
  assert.equal(classifyReferralError({ message: "Network Error" }), "error");
  assert.equal(classifyReferralError(undefined), "error");
});
