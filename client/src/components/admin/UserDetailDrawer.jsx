import { useEffect, useState } from "react";
import { AlertCircle, Coins, Gift, Save, ShieldAlert, X } from "lucide-react";
import { toast } from "sonner";
import api from "../../api";
import {
  formatRelativeTime,
  getActivityMeta,
  parseCsvList,
  validateCreditAdjustment,
} from "../../utils/adminFormat";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";

function UserDetailDrawer({ user, currentAdminId, onClose, onUserUpdated }) {
  const isSelf = Boolean(user && currentAdminId && user.id === currentAdminId);

  const [name, setName] = useState(user?.name || "");
  const [role, setRole] = useState(
    user?.role === "superadmin" ? "admin" : user?.role || "user",
  );
  const [isActive, setIsActive] = useState(user?.isActive !== false);
  const [targetRole, setTargetRole] = useState(user?.profile?.targetRole || "");
  const [experienceLevel, setExperienceLevel] = useState(
    user?.profile?.experienceLevel || "",
  );
  const [skillsText, setSkillsText] = useState(
    Array.isArray(user?.profile?.skills) ? user.profile.skills.join(", ") : "",
  );
  const [projectsText, setProjectsText] = useState(
    Array.isArray(user?.profile?.projects)
      ? user.profile.projects.join("\n")
      : "",
  );
  const [education, setEducation] = useState(user?.profile?.education || "");
  const [resumeSummary, setResumeSummary] = useState(
    user?.profile?.resumeSummary || "",
  );
  const [editReason, setEditReason] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState("");

  const [creditDelta, setCreditDelta] = useState("");
  const [creditReason, setCreditReason] = useState("");
  const [creditType, setCreditType] = useState("manual_adjustment");
  const [savingCredits, setSavingCredits] = useState(false);
  const [creditError, setCreditError] = useState("");

  useEffect(() => {
    if (!user) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [user, onClose]);

  if (!user) return null;

  const activityMeta = getActivityMeta(user.currentActivity?.state || "offline");
  const parsedDelta = Number(String(creditDelta).trim());
  const previewBalance =
    String(creditDelta).trim() !== "" && Number.isInteger(parsedDelta)
      ? user.credits + parsedDelta
      : null;

  const handleSaveProfile = async (event) => {
    event.preventDefault();
    setProfileError("");

    const trimmedName = name.trim();
    if (!trimmedName) {
      setProfileError("Display name is required.");
      return;
    }

    const payload = {
      name: trimmedName,
      profile: {
        targetRole: targetRole.trim(),
        experienceLevel: experienceLevel.trim(),
        skills: parseCsvList(skillsText),
        projects: parseCsvList(projectsText),
        education: education.trim(),
        resumeSummary: resumeSummary.trim(),
      },
    };

    if (!isSelf) {
      payload.role = role;
      payload.isActive = isActive;
    }

    if (editReason.trim()) {
      payload.reason = editReason.trim();
    }

    try {
      setSavingProfile(true);
      const { data } = await api.patch(`/api/admin/users/${user.id}`, payload);
      toast.success(`Saved updates for ${data.user.name}.`);
      setEditReason("");
      onUserUpdated?.(data.user);
    } catch (error) {
      const message =
        error.response?.data?.message || "Failed to save user changes.";
      setProfileError(message);
    } finally {
      setSavingProfile(false);
    }
  };

  const applyPreset = (delta, reason, type) => {
    setCreditDelta(String(delta));
    setCreditReason(reason);
    setCreditType(type);
    setCreditError("");
  };

  const handleAdjustCredits = async (event) => {
    event.preventDefault();
    setCreditError("");

    const check = validateCreditAdjustment(
      creditDelta,
      creditReason,
      user.credits,
    );
    if (!check.valid) {
      setCreditError(check.error);
      return;
    }

    try {
      setSavingCredits(true);
      const { data } = await api.post(`/api/admin/users/${user.id}/credits`, {
        delta: check.delta,
        reason: check.reason,
        type: creditType,
      });
      toast.success(
        `${check.delta > 0 ? `+${check.delta}` : check.delta} credits applied to ${data.user.name}.`,
      );
      setCreditDelta("");
      setCreditReason("");
      setCreditType("manual_adjustment");
      onUserUpdated?.(data.user);
    } catch (error) {
      const message =
        error.response?.data?.message || "Failed to adjust user credits.";
      setCreditError(message);
    } finally {
      setSavingCredits(false);
    }
  };

  return (
    <div
      className="admin-drawer fixed inset-0 z-50 flex justify-end bg-[var(--surface-scrim)] supports-backdrop-filter:backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-drawer-title"
        className="glass-surface flex h-full w-full max-w-xl flex-col rounded-l-[var(--radius-xl)] border-l border-border text-foreground shadow-[var(--shadow-sheet)]"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-5">
          <div className="min-w-0">
            <p className="text-xs font-medium text-primary">
              Manage user
            </p>
            <h2
              id="admin-drawer-title"
              className="mt-1 truncate font-heading text-xl font-semibold tracking-[-0.015em] text-foreground"
            >
              {user.name}
            </h2>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {user.email}
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span
                className={`inline-flex items-center gap-1.5 font-medium ${activityMeta.tone}`}
              >
                <span className={`size-2 rounded-full ${activityMeta.dot}`} />
                {activityMeta.label}
              </span>
              <span className="text-muted-foreground">·</span>
              <span className="font-mono tabular-nums text-foreground">
                {user.credits} credits
              </span>
              <span className="text-muted-foreground">·</span>
              <span className="font-mono tabular-nums text-muted-foreground">
                {user.interviewsCount} interviews
              </span>
              <span className="text-muted-foreground">·</span>
              <span className="font-mono tabular-nums text-muted-foreground">
                {user.profileCompleteness}% profile
              </span>
            </div>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Close user drawer"
            onClick={onClose}
          >
            <X className="size-4" />
          </Button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-8 overflow-y-auto px-6 py-6">
          {/* Quick Metadata Strip */}
          <dl className="grid grid-cols-3 divide-x divide-border overflow-hidden rounded-[var(--radius-md)] border border-border bg-[var(--surface-grouped)]">
            <div className="p-3">
              <dt className="text-[11px] font-medium text-muted-foreground">
                Referral code
              </dt>
              <dd className="mt-1 font-mono text-xs font-semibold text-foreground">
                {user.referralCode || "None"}
              </dd>
            </div>
            <div className="p-3">
              <dt className="text-[11px] font-medium text-muted-foreground">
                Referrals
              </dt>
              <dd className="mt-1 text-xs font-semibold tabular-nums text-foreground">
                {user.referralCount}
              </dd>
            </div>
            <div className="p-3">
              <dt className="text-[11px] font-medium text-muted-foreground">
                Last active
              </dt>
              <dd className="mt-1 text-xs tabular-nums text-foreground">
                {formatRelativeTime(user.lastActiveAt || user.lastLoginAt)}
              </dd>
            </div>
          </dl>

          {/* Section 1: Atomic Credit & Referral Bonus */}
          <form
            onSubmit={handleAdjustCredits}
            className="space-y-4 rounded-[var(--radius-md)] border border-border bg-[var(--surface-elevated)] p-5 shadow-[var(--shadow-sm)]"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Coins className="size-4 text-primary" aria-hidden="true" />
                <h3 className="font-montserrat text-sm font-semibold text-foreground">
                  Adjust Credits &amp; Referral Bonus
                </h3>
              </div>
              <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                Balance: {user.credits}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  applyPreset(50, "Referral bonus", "referral_bonus")
                }
              >
                <Gift className="size-3.5 text-primary" aria-hidden="true" />
                +50 Referral Bonus
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  applyPreset(100, "Manual grant", "manual_adjustment")
                }
              >
                +100 Grant
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  applyPreset(200, "Promotional bonus", "manual_adjustment")
                }
              >
                +200 Bonus
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  applyPreset(-50, "Credit correction", "manual_adjustment")
                }
              >
                -50 Deduct
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="admin-credit-delta">Delta (+/-)</Label>
                <Input
                  id="admin-credit-delta"
                  type="number"
                  step="1"
                  min="-10000"
                  max="10000"
                  placeholder="e.g. 50"
                  value={creditDelta}
                  onChange={(e) => setCreditDelta(e.target.value)}
                  className="font-mono tabular-nums"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="admin-credit-reason">Audit Reason</Label>
                <Input
                  id="admin-credit-reason"
                  type="text"
                  maxLength={240}
                  placeholder="Manual grant or Referral bonus"
                  value={creditReason}
                  onChange={(e) => setCreditReason(e.target.value)}
                />
              </div>
            </div>

            {previewBalance !== null && (
              <p
                className={`font-mono text-xs tabular-nums ${
                  previewBalance < 0
                    ? "text-destructive"
                    : "text-muted-foreground"
                }`}
              >
                Projected balance: {user.credits} → {previewBalance} credits
              </p>
            )}

            {creditError && (
              <Alert variant="destructive" role="alert">
                <AlertCircle className="size-4" aria-hidden="true" />
                <AlertDescription>{creditError}</AlertDescription>
              </Alert>
            )}

            <div className="flex justify-end">
              <Button type="submit" size="sm" disabled={savingCredits}>
                {savingCredits ? "Applying…" : "Apply Credit Adjustment"}
              </Button>
            </div>
          </form>

          {/* Section 2: Account & Profile Editor */}
          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="border-b border-border pb-2">
              <h3 className="font-montserrat text-sm font-semibold text-foreground">
                Account &amp; Saved Resume Profile
              </h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Changes are recorded in the admin audit log.
              </p>
            </div>

            {isSelf && (
              <Alert role="status">
                <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
                <AlertDescription>
                  Self-lockout protection active: you cannot demote or
                  deactivate your own admin account.
                </AlertDescription>
              </Alert>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="admin-edit-name">Full Name</Label>
                <Input
                  id="admin-edit-name"
                  type="text"
                  maxLength={120}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="admin-edit-role">Role</Label>
                <select
                  id="admin-edit-role"
                  disabled={isSelf}
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="flex h-9 w-full border border-input bg-background px-3 py-1 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <option value="user">Candidate (user)</option>
                  <option value="admin">Administrator (admin)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <Label>Account Status</Label>
                <div className="flex border border-input bg-background">
                  <button
                    type="button"
                    disabled={isSelf}
                    onClick={() => setIsActive(true)}
                    className={`flex-1 py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                      isActive
                        ? "bg-emerald-600 text-white dark:bg-emerald-500 dark:text-black"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Active
                  </button>
                  <button
                    type="button"
                    disabled={isSelf}
                    onClick={() => setIsActive(false)}
                    className={`flex-1 border-l border-input py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                      !isActive
                        ? "bg-destructive text-destructive-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Deactivated
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="admin-edit-target-role">Target Role</Label>
                <Input
                  id="admin-edit-target-role"
                  type="text"
                  maxLength={120}
                  placeholder="e.g. Senior Backend Engineer"
                  value={targetRole}
                  onChange={(e) => setTargetRole(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="admin-edit-exp">Experience Level</Label>
                <Input
                  id="admin-edit-exp"
                  type="text"
                  maxLength={120}
                  placeholder="e.g. 5 years"
                  value={experienceLevel}
                  onChange={(e) => setExperienceLevel(e.target.value)}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="admin-edit-skills">
                  Skills (comma-separated)
                </Label>
                <Input
                  id="admin-edit-skills"
                  type="text"
                  placeholder="React, Node.js, PostgreSQL, System Design"
                  value={skillsText}
                  onChange={(e) => setSkillsText(e.target.value)}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="admin-edit-projects">
                  Projects (one per line or comma-separated)
                </Label>
                <Textarea
                  id="admin-edit-projects"
                  rows={2}
                  placeholder="Distributed Job Queue"
                  value={projectsText}
                  onChange={(e) => setProjectsText(e.target.value)}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="admin-edit-education">Education</Label>
                <Input
                  id="admin-edit-education"
                  type="text"
                  maxLength={240}
                  placeholder="B.Tech Computer Science"
                  value={education}
                  onChange={(e) => setEducation(e.target.value)}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="admin-edit-summary">Resume Summary</Label>
                <Textarea
                  id="admin-edit-summary"
                  rows={3}
                  maxLength={2000}
                  placeholder="Summary extracted from candidate resume…"
                  value={resumeSummary}
                  onChange={(e) => setResumeSummary(e.target.value)}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="admin-edit-reason">
                  Change Note (optional)
                </Label>
                <Input
                  id="admin-edit-reason"
                  type="text"
                  maxLength={240}
                  placeholder="Why are you updating this account?"
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                />
              </div>
            </div>

            {profileError && (
              <Alert variant="destructive" role="alert">
                <AlertCircle className="size-4" aria-hidden="true" />
                <AlertDescription>{profileError}</AlertDescription>
              </Alert>
            )}

            <div className="flex items-center justify-end gap-3 border-t border-border pt-4">
              <Button type="button" variant="outline" onClick={onClose}>
                Close
              </Button>
              <Button type="submit" disabled={savingProfile}>
                <Save className="size-3.5" aria-hidden="true" />
                {savingProfile ? "Saving…" : "Save Changes"}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

export default UserDetailDrawer;
