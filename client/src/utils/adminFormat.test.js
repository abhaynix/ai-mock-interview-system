import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isAdminUser,
  deriveActivityFromRoute,
  formatRelativeTime,
  formatShortDate,
  parseCsvList,
  formatAuditAction,
  summarizeAuditEntry,
  validateCreditAdjustment,
} from "./adminFormat.js";

describe("adminFormat helpers", () => {
  it("recognizes admin and superadmin roles only", () => {
    assert.equal(isAdminUser({ role: "admin" }), true);
    assert.equal(isAdminUser({ role: "superadmin" }), true);
    assert.equal(isAdminUser({ role: "user" }), false);
    assert.equal(isAdminUser(null), false);
  });

  it("derives live activity states from routes accurately", () => {
    assert.equal(deriveActivityFromRoute("/interview", true), "in_interview");
    assert.equal(deriveActivityFromRoute("/interview", false), "setting_up");
    assert.equal(deriveActivityFromRoute("/profile", false), "editing_profile");
    assert.equal(deriveActivityFromRoute("/settings", false), "editing_profile");
    assert.equal(deriveActivityFromRoute("/report/abc-123", false), "viewing_report");
    assert.equal(deriveActivityFromRoute("/dashboard", false), "browsing");
  });

  it("formats relative times and UTC short dates cleanly", () => {
    const now = Date.UTC(2026, 4, 10, 12, 0, 0);
    assert.equal(formatRelativeTime(new Date(now - 5_000).toISOString(), now), "Just now");
    assert.equal(formatRelativeTime(new Date(now - 42_000).toISOString(), now), "42s ago");
    assert.equal(formatRelativeTime(new Date(now - 15 * 60_000).toISOString(), now), "15m ago");
    assert.equal(formatRelativeTime(new Date(now - 3 * 3600_000).toISOString(), now), "3h ago");
    assert.equal(formatRelativeTime(null, now), "Never");
    assert.equal(formatShortDate("2026-05-10"), "May 10");
  });

  it("parses comma and newline delimited profile lists", () => {
    assert.deepEqual(parseCsvList("React, Node.js\n PostgreSQL , ,TypeScript "), [
      "React",
      "Node.js",
      "PostgreSQL",
      "TypeScript",
    ]);
    assert.deepEqual(parseCsvList(""), []);
  });

  it("validates credit adjustment inputs and prevents overdrafts", () => {
    assert.equal(validateCreditAdjustment("0", "Bonus", 100).valid, false);
    assert.equal(validateCreditAdjustment("12.5", "Bonus", 100).valid, false);
    assert.equal(validateCreditAdjustment("15000", "Bonus", 100).valid, false);
    assert.equal(validateCreditAdjustment("-150", "Penalty", 100).valid, false);
    assert.equal(validateCreditAdjustment("50", "Hi", 100).valid, false);

    const ok = validateCreditAdjustment("50", "Referral bonus", 100);
    assert.equal(ok.valid, true);
    assert.equal(ok.delta, 50);
    assert.equal(ok.reason, "Referral bonus");
  });

  it("formats audit actions and summaries from backend log payloads", () => {
    assert.equal(formatAuditAction("credits_adjusted"), "Credits Adjusted");
    assert.equal(formatAuditAction("referral_bonus_granted"), "Referral Bonus");
    assert.equal(formatAuditAction("user_deactivated"), "User Deactivated");
    assert.equal(
      summarizeAuditEntry({
        action: "referral_bonus_granted",
        delta: 50,
        metadata: { previousCredits: 100, newCredits: 150 },
      }),
      "+50 cr → 150 cr",
    );
    assert.equal(
      summarizeAuditEntry({
        action: "user_updated",
        delta: null,
        metadata: { changedFields: ["name", "profile.targetRole"] },
      }),
      "Fields: name, profile.targetRole",
    );
  });
});
