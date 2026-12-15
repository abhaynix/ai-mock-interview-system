export const ADMIN_ROLES = new Set(["admin", "superadmin"]);

export function isAdminUser(user) {
  return Boolean(user && typeof user.role === "string" && ADMIN_ROLES.has(user.role));
}

export const ACTIVITY_META = {
  in_interview: {
    label: "In Interview",
    tone: "text-emerald-700 dark:text-emerald-400",
    dot: "bg-emerald-500",
  },
  setting_up: {
    label: "Setting Up",
    tone: "text-sky-700 dark:text-sky-400",
    dot: "bg-sky-500",
  },
  editing_profile: {
    label: "Editing Profile",
    tone: "text-amber-700 dark:text-amber-400",
    dot: "bg-amber-500",
  },
  viewing_report: {
    label: "Viewing Report",
    tone: "text-indigo-700 dark:text-indigo-400",
    dot: "bg-indigo-500",
  },
  browsing: {
    label: "Browsing",
    tone: "text-teal-700 dark:text-teal-400",
    dot: "bg-teal-500",
  },
  idle: {
    label: "Idle",
    tone: "text-muted-foreground",
    dot: "bg-amber-400",
  },
  offline: {
    label: "Offline",
    tone: "text-muted-foreground",
    dot: "bg-border",
  },
};

export function getActivityMeta(state) {
  return ACTIVITY_META[state] || ACTIVITY_META.offline;
}

export function deriveActivityFromRoute(pathname, hasActiveInterview = false) {
  if (!pathname || typeof pathname !== "string") return "browsing";
  if (pathname.startsWith("/interview")) {
    return hasActiveInterview ? "in_interview" : "setting_up";
  }
  if (pathname.startsWith("/profile") || pathname.startsWith("/settings")) {
    return "editing_profile";
  }
  if (pathname.startsWith("/report")) {
    return "viewing_report";
  }
  return "browsing";
}

export function formatRelativeTime(value, nowMs = Date.now()) {
  if (!value) return "Never";
  const ts = value instanceof Date ? value.getTime() : Date.parse(value);
  if (Number.isNaN(ts)) return "Never";

  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 15) return "Just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;

  return new Date(ts).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatShortDate(isoDate) {
  if (!isoDate || typeof isoDate !== "string") return "";
  const parsed = Date.parse(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(parsed)) return isoDate;
  return new Date(parsed).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function formatTimestamp(value) {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function parseCsvList(raw) {
  if (!raw || typeof raw !== "string") return [];
  return raw
    .split(/[,\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function formatAuditAction(action) {
  switch (String(action || "").toLowerCase()) {
    case "user_updated":
      return "User Updated";
    case "credits_adjusted":
      return "Credits Adjusted";
    case "referral_bonus_granted":
      return "Referral Bonus";
    case "user_deactivated":
      return "User Deactivated";
    case "user_reactivated":
      return "User Reactivated";
    case "role_changed":
      return "Role Changed";
    default:
      return action || "Admin Action";
  }
}

export function summarizeAuditEntry(entry) {
  if (!entry || typeof entry !== "object") return "—";
  const metadata = entry.metadata && typeof entry.metadata === "object" ? entry.metadata : {};
  const action = String(entry.action || "").toLowerCase();

  if (
    action === "credits_adjusted" ||
    action === "referral_bonus_granted" ||
    typeof entry.delta === "number"
  ) {
    const delta = Number(entry.delta || 0);
    const sign = delta > 0 ? `+${delta}` : `${delta}`;
    const nextBalance =
      metadata.newCredits !== undefined ? ` → ${metadata.newCredits} cr` : "";
    return `${sign} cr${nextBalance}`;
  }

  if (Array.isArray(metadata.changedFields) && metadata.changedFields.length > 0) {
    return `Fields: ${metadata.changedFields.join(", ")}`;
  }

  return "—";
}

export function validateCreditAdjustment(deltaInput, reasonInput, currentBalance = 0) {
  const trimmed = String(deltaInput ?? "").trim();
  if (!trimmed) {
    return { valid: false, error: "Enter a non-zero credit amount." };
  }
  const delta = Number(trimmed);
  if (!Number.isInteger(delta) || delta === 0) {
    return { valid: false, error: "Credit delta must be a non-zero whole number." };
  }
  if (delta < -10000 || delta > 10000) {
    return { valid: false, error: "Credit delta must be between -10,000 and +10,000." };
  }
  if (currentBalance + delta < 0) {
    return {
      valid: false,
      error: `Cannot reduce below 0 credits (current balance: ${currentBalance}).`,
    };
  }
  const reason = String(reasonInput ?? "").trim();
  if (reason.length < 3 || reason.length > 240) {
    return { valid: false, error: "Reason must be between 3 and 240 characters." };
  }
  return { valid: true, delta, reason };
}
