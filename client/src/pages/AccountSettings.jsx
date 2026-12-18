import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Check, Copy, Link2, Users } from "lucide-react";
import api from "../api";
import { selectUser, setUserData } from "../redux/userSlice";
import { buildReferralUrl } from "../utils/referral";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Separator } from "@/components/ui/separator";
import DeleteAccountDialog from "@/components/DeleteAccountDialog";

async function copyTextToClipboard(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall through to execCommand fallback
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
    <div className="wrap wrap-narrow py-8 sm:py-10 space-y-6">
      <PageHeader
        kicker="Account"
        title="Account Settings"
        description="Manage your account details and share your personal referral link."
        actions={
          <Button variant="outline" render={<Link to="/profile" />}>
            View full profile
          </Button>
        }
      />

      <Card>
        <CardContent className="pt-6">
          <dl className="grid gap-5 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold text-muted-foreground">
                Signed in as
              </dt>
              <dd className="mt-1.5 text-sm font-medium text-foreground truncate">
                {user?.name || "Candidate"}
              </dd>
              <dd className="text-xs text-muted-foreground truncate">
                {user?.email || "Email unavailable"}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-muted-foreground">
                Available credits
              </dt>
              <dd className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-foreground">
                {user?.credits ?? 0}
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <Card aria-labelledby="referral-program-heading">
        <CardHeader>
          <CardTitle id="referral-program-heading">Referral program</CardTitle>
          <CardDescription>
            Invite friends to practice AI mock interviews. When a new user signs up through your
            link, both of you automatically receive{" "}
            <span className="font-mono font-semibold tabular-nums text-foreground">
              +200 bonus credits
            </span>
            .
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-6">
          <Separator />

          <dl className="grid gap-6 sm:grid-cols-3">
            <div>
              <dt className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                <Users className="size-3.5 text-primary" aria-hidden="true" />
                Referred users
              </dt>
              <dd
                data-testid="referral-count"
                className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-foreground"
              >
                {referralCount}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-muted-foreground">
                Credits earned
              </dt>
              <dd
                data-testid="referral-credits-earned"
                className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-primary"
              >
                +{referralCount * 200}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-muted-foreground">
                Reward each
              </dt>
              <dd className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-foreground">
                +200
              </dd>
            </div>
          </dl>

          <Separator />

          {errorMessage && (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{errorMessage}</AlertDescription>
            </Alert>
          )}

          {referralLink ? (
            <div className="space-y-3">
              <Label htmlFor="referral-link-input">Your shareable referral link</Label>
              <div className="flex flex-col gap-3 sm:flex-row">
                <Input
                  id="referral-link-input"
                  type="text"
                  readOnly
                  value={referralLink}
                  onFocus={(e) => e.target.select()}
                  aria-label="Your shareable referral link"
                  className="font-mono text-xs sm:text-sm"
                />
                <Button type="button" onClick={handleCopyLink} className="shrink-0">
                  {copied ? (
                    <>
                      <Check className="size-3.5" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5" aria-hidden="true" />
                      Copy link
                    </>
                  )}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Referral code:{" "}
                <span className="font-mono font-medium text-foreground">{referralCode}</span> ·
                Applies automatically when a new user signs up
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-medium text-foreground">No referral link generated yet</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Create your unique link once and share it anywhere.
                </p>
              </div>
              <Button
                type="button"
                onClick={handleGenerateReferralLink}
                disabled={generating}
                className="shrink-0"
              >
                <Link2 className="size-3.5" aria-hidden="true" />
                {generating ? "Generating…" : "Generate referral link"}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card aria-labelledby="delete-account-heading">
        <CardHeader>
          <CardTitle id="delete-account-heading">Delete account</CardTitle>
          <CardDescription>
            Permanently remove your account, interview history, saved resume and remaining
            credits. This cannot be undone.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DeleteAccountDialog />
        </CardContent>
      </Card>
    </div>
  );
}
