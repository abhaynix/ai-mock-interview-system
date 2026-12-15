import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Check, Copy, Link2, Users } from "lucide-react";
import api from "../api";
import { selectUser, setUserData } from "../redux/userSlice";
import { buildReferralUrl } from "../utils/referral";

async function copyTextToClipboard(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall through to execCommand fallback (e.g. sandboxed iframes without Clipboard API permission)
    }
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.top = "0";
  textarea.style.left = "0";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  const ok = document.execCommand("copy");
  document.body.removeChild(textarea);
  if (!ok) {
    throw new Error("Clipboard copy unavailable");
  }
}

export default function AccountSettings() {
  const dispatch = useDispatch();
  const user = useSelector(selectUser);
  const [generating, setGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [copied, setCopied] = useState(false);

  const referralCode = user?.referralCode || "";
  const referralCount = Number(user?.referralCount ?? 0);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const referralLink = referralCode ? buildReferralUrl(origin, referralCode) : "";

  const handleGenerateReferralLink = async () => {
    setGenerating(true);
    setErrorMessage("");
    try {
      const { data } = await api.post("/api/user/referral-code");
      if (user) {
        dispatch(
          setUserData({
            ...user,
            referralCode: data.referralCode,
            referralCount: data.referralCount ?? referralCount,
          }),
        );
      }
      toast.success("Your referral link is ready to share.");
    } catch (error) {
      const message =
        error.response?.data?.message ||
        "Could not generate your referral link. Please try again.";
      setErrorMessage(message);
      toast.error(message);
    } finally {
      setGenerating(false);
    }
  };

  const handleCopyLink = async () => {
    if (!referralLink) return;
    try {
      await copyTextToClipboard(referralLink);
      setCopied(true);
      toast.success("Referral link copied to clipboard!");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Unable to copy link automatically. Please select and copy it manually.");
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-5 py-10 sm:px-8 space-y-6">
      <header className="rounded-3xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 sm:p-8 shadow-xs">
        <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">Account</p>
        <h1 className="mt-2 text-2xl sm:text-3xl font-semibold tracking-tight text-gray-900 dark:text-gray-100">
          Account Settings
        </h1>
        <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
          Manage your account preferences and share your personal referral link.
        </p>

        <dl className="mt-6 grid gap-5 border-t border-gray-200 dark:border-gray-700 pt-6 sm:grid-cols-3">
          <div>
            <dt className="text-xs font-medium text-gray-500 dark:text-gray-400">Signed in as</dt>
            <dd className="mt-1 text-sm font-medium text-gray-900 dark:text-gray-100 truncate">
              {user?.name || "Candidate"}
            </dd>
            <dd className="text-xs text-gray-500 dark:text-gray-400 truncate">
              {user?.email || "Email unavailable"}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-gray-500 dark:text-gray-400">Available credits</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums text-gray-900 dark:text-gray-100">
              {user?.credits ?? 0}
            </dd>
          </div>
          <div className="flex items-end sm:justify-end">
            <Link
              to="/profile"
              className="text-sm font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
            >
              View full profile
            </Link>
          </div>
        </dl>
      </header>

      <section
        aria-labelledby="referral-program-heading"
        className="rounded-3xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 sm:p-8 shadow-xs"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-xl">
            <h2
              id="referral-program-heading"
              className="text-lg font-semibold text-gray-900 dark:text-gray-100"
            >
              Referral Program
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-gray-600 dark:text-gray-400">
              Invite friends to practice AI mock interviews. When a new user signs up through your
              link, both of you automatically receive{" "}
              <span className="font-semibold text-gray-900 dark:text-gray-100 tabular-nums">
                +200 bonus credits
              </span>
              .
            </p>
          </div>
        </div>

        <dl className="mt-6 grid gap-6 border-y border-gray-200 dark:border-gray-700 py-5 sm:grid-cols-3">
          <div>
            <dt className="flex items-center gap-2 text-xs font-medium text-gray-500 dark:text-gray-400">
              <Users className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              Total referred users
            </dt>
            <dd
              data-testid="referral-count"
              className="mt-1.5 text-2xl font-semibold tabular-nums text-gray-900 dark:text-gray-100"
            >
              {referralCount}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-gray-500 dark:text-gray-400">
              Credits earned
            </dt>
            <dd
              data-testid="referral-credits-earned"
              className="mt-1.5 text-2xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400"
            >
              +{referralCount * 200}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-gray-500 dark:text-gray-400">
              Reward per referral
            </dt>
            <dd className="mt-1.5 text-2xl font-semibold tabular-nums text-gray-900 dark:text-gray-100">
              +200 each
            </dd>
          </div>
        </dl>

        {errorMessage && (
          <div
            role="alert"
            className="mt-5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-700 dark:text-red-400"
          >
            {errorMessage}
          </div>
        )}

        <div className="mt-6">
          {referralLink ? (
            <div className="space-y-3">
              <label
                htmlFor="referral-link-input"
                className="block text-sm font-medium text-gray-700 dark:text-gray-300"
              >
                Your shareable referral link
              </label>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  id="referral-link-input"
                  type="text"
                  readOnly
                  value={referralLink}
                  onFocus={(e) => e.target.select()}
                  aria-label="Your shareable referral link"
                  className="w-full min-h-11 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 px-3.5 py-2.5 font-mono text-sm text-gray-900 dark:text-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                />
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-500 px-5 py-2.5 text-sm font-medium text-white transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900"
                >
                  {copied ? (
                    <>
                      <Check className="h-4 w-4" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" aria-hidden="true" />
                      Copy Link
                    </>
                  )}
                </button>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 text-xs text-gray-500 dark:text-gray-400">
                <span>
                  Referral code:{" "}
                  <span className="font-mono font-medium text-gray-700 dark:text-gray-300">
                    {referralCode}
                  </span>
                </span>
                <span aria-hidden="true" className="hidden sm:inline">
                  ·
                </span>
                <span>Applies automatically when a new user signs up</span>
              </div>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                  No referral link generated yet
                </p>
                <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                  Create your unique link once and share it anywhere.
                </p>
              </div>
              <button
                type="button"
                onClick={handleGenerateReferralLink}
                disabled={generating}
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-black dark:bg-emerald-600 hover:bg-gray-800 dark:hover:bg-emerald-500 px-5 py-2.5 text-sm font-medium text-white transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900"
              >
                <Link2 className="h-4 w-4" aria-hidden="true" />
                {generating ? "Generating…" : "Generate Referral Link"}
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
