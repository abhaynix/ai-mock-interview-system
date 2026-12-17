import { useCallback, useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Check, Clock, Copy, Gift, RefreshCw, Share2, Users } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { toast } from "sonner";
import api from "../api";
import { appConfig } from "../config";
import { setUserData } from "../redux/userSlice";
import { buildReferralUrl, classifyReferralError, getStoredReferralCode } from "../utils/referral";
import { PageHeader } from "@/components/shared/PageHeader";
import { EmptyState, ErrorState, LoadingState } from "@/components/shared/StateBlocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

async function copyTextToClipboard(value) {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }

  if (typeof document === "undefined") {
    throw new Error("Clipboard unavailable");
  }

  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  const ok = document.execCommand("copy");
  document.body.removeChild(textarea);
  if (!ok) {
    throw new Error("Copy failed");
  }
}

function SignInCard() {
  const location = useLocation();
  const invited = Boolean(getStoredReferralCode());
  return (
    <Card>
      <CardHeader className="space-y-1.5">
        <p className="font-mono text-[0.6875rem] font-semibold tracking-[0.16em] text-primary uppercase">
          {invited ? "You've been invited" : "Sign in to continue"}
        </p>
        <CardTitle>{invited ? "Claim your bonus credits" : "Get your referral link"}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
          {invited
            ? "You've been invited! Sign in to claim your +200 bonus credits and get your own referral link."
            : "Sign in to get your personal referral link, track your invites, and earn +200 credits for every friend who joins."}
        </p>
        <Button
          render={<Link to="/auth" state={{ from: location }} />}
          className="min-h-11 w-full sm:w-auto"
        >
          Sign in with Google
        </Button>
      </CardContent>
    </Card>
  );
}

export default function Referrals({ sessionReady = true }) {
  const user = useSelector((state) => state.user.userData);
  const isAuthenticated = useSelector((state) => state.user.isAuthenticated);
  const dispatch = useDispatch();
  const userRef = useRef(user);
  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copiedTarget, setCopiedTarget] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const handleRetry = useCallback(() => {
    setLoading(true);
    setError("");
    setReloadTick((t) => t + 1);
  }, []);

  useEffect(() => {
    // Wait for the session to hydrate, and never call the protected endpoint signed out.
    if (!sessionReady || !isAuthenticated) return undefined;
    let active = true;
    api
      .get("/api/user/referrals")
      .then(({ data: result }) => {
        if (!active) return;
        setNowMs(Date.now());
        setData(result);
        const user = userRef.current;
        if (user) {
          const nextCredits = typeof result?.credits === "number" ? result.credits : user.credits;
          const nextCode = result?.referralCode ?? user.referralCode;
          const nextCount =
            typeof result?.referralCount === "number" ? result.referralCount : user.referralCount;

          if (
            nextCredits !== user.credits ||
            nextCode !== user.referralCode ||
            nextCount !== user.referralCount
          ) {
            dispatch(
              setUserData({
                ...user,
                credits: nextCredits,
                referralCode: nextCode,
                referralCount: nextCount,
              }),
            );
          }
        }
      })
      .catch((requestError) => {
        if (!active) return;
        if (classifyReferralError(requestError) === "unauthorized") {
          // Session is gone (the shared client already tried one refresh): show the sign-in card.
          dispatch(setUserData(null));
          return;
        }
        setError("Could not load your referral dashboard. Please try again.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [dispatch, sessionReady, isAuthenticated, reloadTick]);

  const referralCode = data?.referralCode || "";
  const referralCodeExpiresAt = data?.referralCodeExpiresAt || null;
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const referralLink = buildReferralUrl(origin, referralCode);
  const rewardPerReferral = data?.rewardPerReferral ?? 200;

  const formatRemainingTime = (expiresAt) => {
    if (!expiresAt) return "Valid for 24 hours";
    const diffMs = new Date(expiresAt).getTime() - nowMs;
    if (diffMs <= 0) return "Expired";
    const totalMins = Math.ceil(diffMs / 60000);
    const hours = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    if (hours > 0) return `Expires in ${hours}h ${mins}m`;
    return `Expires in ${mins}m`;
  };

  const handleGenerateCode = async () => {
    setGenerating(true);
    try {
      const { data: result } = await api.post("/api/user/referral-code");
      setNowMs(Date.now());
      setData((prev) =>
        prev
          ? {
              ...prev,
              referralCode: result.referralCode,
              referralCodeExpiresAt: result.referralCodeExpiresAt ?? null,
            }
          : prev,
      );
      if (user) {
        dispatch(
          setUserData({
            ...user,
            referralCode: result.referralCode,
            referralCodeExpiresAt: result.referralCodeExpiresAt ?? null,
          }),
        );
      }
      toast.success("Generated a new 24-hour single-use referral link.");
    } catch (requestError) {
      toast.error(
        requestError.response?.data?.message ||
          "Could not generate a new referral link.",
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = async (value, target, label) => {
    if (!value) return;
    try {
      await copyTextToClipboard(value);
      setCopiedTarget(target);
      toast.success(`${label} copied to clipboard.`);
      setTimeout(() => {
        setCopiedTarget((prev) => (prev === target ? null : prev));
      }, 2000);
    } catch {
      toast.error(`Could not copy ${label.toLowerCase()}.`);
    }
  };

  const handleShare = async () => {
    if (!referralLink) return;
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: `Join ${appConfig.brandName}`,
          text: `Sign up for ${appConfig.brandName} with my referral link to get +${rewardPerReferral} bonus credits.`,
          url: referralLink,
        });
        return;
      } catch (err) {
        if (err?.name === "AbortError") return;
      }
    }
    await handleCopy(referralLink, "link", "Referral link");
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 sm:py-10 space-y-8">
      <PageHeader
        kicker="Invite & earn"
        title="Referrals"
        description={`Give your friends +${rewardPerReferral} credits on signup and earn +${rewardPerReferral} credits for every successful referral.`}
      />

      {!sessionReady ? (
        <LoadingState label="Restoring your session…" />
      ) : !isAuthenticated ? (
        <SignInCard />
      ) : loading ? (
        <LoadingState label="Loading your referral dashboard…" />
      ) : error ? (
        <ErrorState
          message={error}
          action={
            <Button type="button" variant="outline" size="sm" onClick={handleRetry}>
              Retry
            </Button>
          }
        />
      ) : (
        <>
          {/* Referral Link & Code Sharing */}
          <Card>
            <CardHeader className="space-y-1.5">
              <p className="font-mono text-[0.6875rem] font-semibold tracking-[0.16em] text-primary uppercase">
                Invite friends
              </p>
              <CardTitle>Your referral link</CardTitle>
              <p className="text-sm text-muted-foreground">
                Share this link with friends. When they create a new {appConfig.brandName} account,
                you both receive{" "}
                <span className="font-mono font-semibold tabular-nums text-foreground">
                  +{rewardPerReferral} credits
                </span>
                .
              </p>
            </CardHeader>
            <CardContent className="space-y-5">
              {referralCode ? (
                <>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <div className="flex-1 overflow-x-auto border border-border bg-muted/40 px-3.5 py-2.5 font-mono text-xs text-foreground sm:text-sm">
                      <span className="whitespace-nowrap">{referralLink || "Unavailable"}</span>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleCopy(referralLink, "link", "Referral link")}
                        disabled={!referralLink}
                      >
                        {copiedTarget === "link" ? (
                          <Check className="size-3.5" aria-hidden="true" />
                        ) : (
                          <Copy className="size-3.5" aria-hidden="true" />
                        )}
                        {copiedTarget === "link" ? "Copied" : "Copy link"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleShare}
                        disabled={!referralLink}
                      >
                        <Share2 className="size-3.5" aria-hidden="true" />
                        Share link
                      </Button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                        Your referral code
                      </span>
                      <span className="border border-border bg-background px-2.5 py-1 font-mono text-sm font-semibold tracking-widest text-foreground">
                        {referralCode}
                      </span>
                      <Badge variant="secondary" className="gap-1.5 font-mono text-[0.6875rem]">
                        <Clock className="size-3" aria-hidden="true" />
                        Single-use · {formatRemainingTime(referralCodeExpiresAt)}
                      </Badge>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleCopy(referralCode, "code", "Referral code")}
                    >
                      {copiedTarget === "code" ? (
                        <Check className="size-3.5" aria-hidden="true" />
                      ) : (
                        <Copy className="size-3.5" aria-hidden="true" />
                      )}
                      {copiedTarget === "code" ? "Code copied" : "Copy code"}
                    </Button>
                  </div>
                </>
              ) : (
                <div className="flex flex-col gap-4 border border-dashed border-border bg-muted/20 p-5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-foreground">
                      No active referral link
                    </p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Each referral code is single-use and valid for 24 hours. Your previous code
                      was either used or expired.
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleGenerateCode}
                    disabled={generating}
                    className="shrink-0 self-start sm:self-center"
                  >
                    <RefreshCw
                      className={`size-3.5 ${generating ? "animate-spin" : ""}`}
                      aria-hidden="true"
                    />
                    {generating ? "Generating…" : "Generate referral link"}
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Referral Statistics */}
          <section aria-label="Referral statistics" className="grid gap-4 sm:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-muted-foreground">Total referrals</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="font-mono text-3xl font-semibold tabular-nums text-foreground">
                  {data?.totalReferrals ?? 0}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Completed referral signups
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-muted-foreground">Credits earned</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="font-mono text-3xl font-semibold tabular-nums text-primary">
                  {data?.totalCreditsEarned ?? 0}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  +{rewardPerReferral} credits per signup
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-muted-foreground">Available credits</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="font-mono text-3xl font-semibold tabular-nums text-foreground">
                  {data?.credits ?? user?.credits ?? 0}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Current account balance
                </p>
              </CardContent>
            </Card>
          </section>

          {/* Referral History */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-4">
              <div>
                <CardTitle>Referral history</CardTitle>
                <p className="mt-1 text-xs text-muted-foreground">
                  Only privacy-safe display names and reward statuses are shown.
                </p>
              </div>
              <Badge variant="outline" className="font-mono tabular-nums">
                {data?.referrals?.length ?? 0} total
              </Badge>
            </CardHeader>
            <CardContent>
              {!data?.referrals?.length ? (
                <EmptyState
                  icon={Users}
                  title="No referrals yet"
                  description={`Share your referral link above. When a friend creates a new ${appConfig.brandName} account through your link, you both receive +${rewardPerReferral} credits automatically.`}
                  action={
                    referralLink ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleCopy(referralLink, "link", "Referral link")}
                      >
                        <Gift className="size-3.5" aria-hidden="true" />
                        Copy referral link
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleGenerateCode}
                        disabled={generating}
                      >
                        <RefreshCw
                          className={`size-3.5 ${generating ? "animate-spin" : ""}`}
                          aria-hidden="true"
                        />
                        {generating ? "Generating…" : "Generate referral link"}
                      </Button>
                    )
                  }
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-border text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                        <th className="py-3 pr-4">Referred user</th>
                        <th className="py-3 pr-4">Registration date</th>
                        <th className="py-3 pr-4">Status</th>
                        <th className="py-3 text-right">Reward earned</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {data.referrals.map((item) => (
                        <tr key={item.id}>
                          <td className="py-3.5 pr-4 font-medium text-foreground">
                            {item.referredUserName}
                          </td>
                          <td className="py-3.5 pr-4 font-mono text-xs text-muted-foreground">
                            {item.registeredAt
                              ? new Date(item.registeredAt).toLocaleDateString()
                              : "—"}
                          </td>
                          <td className="py-3.5 pr-4">
                            <Badge variant="secondary" className="capitalize">
                              {item.status}
                            </Badge>
                          </td>
                          <td className="py-3.5 text-right font-mono text-xs font-semibold tabular-nums text-primary">
                            +{item.rewardEarned} credits
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
