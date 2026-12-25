import { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import api from "../api";
import { appConfig, paymentConfig } from "../config";
import { selectUser, setUserData } from "../redux/userSlice";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";

const RAZORPAY_SCRIPT_URL = "https://checkout.razorpay.com/v1/checkout.js";

let razorpayScriptPromise = null;

const SCRIPT_TIMEOUT_MS = 10_000;
const ORDER_TIMEOUT_MS = 20_000;
const VERIFY_TIMEOUT_MS = 30_000;

function notifyPaymentUpdated() {
  window.dispatchEvent(new Event("payment:updated"));
}

function loadRazorpayCheckoutScript() {
  if (typeof window === "undefined") {
    return Promise.resolve(false);
  }
  if (window.Razorpay) {
    return Promise.resolve(true);
  }
  if (razorpayScriptPromise) {
    return razorpayScriptPromise;
  }

  razorpayScriptPromise = new Promise((resolve) => {
    // A tag left over from an earlier failed or hung load never fires again.
    document.querySelector(`script[src="${RAZORPAY_SCRIPT_URL}"]`)?.remove();

    const script = document.createElement("script");
    const finish = () => {
      clearTimeout(timer);
      const ready = Boolean(window.Razorpay);
      if (!ready) {
        script.remove();
        razorpayScriptPromise = null;
      }
      resolve(ready);
    };
    const timer = setTimeout(finish, SCRIPT_TIMEOUT_MS);
    script.src = RAZORPAY_SCRIPT_URL;
    script.async = true;
    script.onload = finish;
    script.onerror = finish;
    document.body.appendChild(script);
  });

  return razorpayScriptPromise;
}

function formatPricePerInterview(amountInr, credits) {
  const interviews = credits / 50;
  if (!interviews || !Number.isFinite(amountInr)) return "—";
  const perInterview = amountInr / interviews;
  return Number.isInteger(perInterview)
    ? `₹${perInterview}`
    : `₹${perInterview.toFixed(2)}`;
}

function reportClientPaymentEvent(payload) {
  return Promise.resolve(api.post("/api/payment/event", payload))
    .catch(() => {})
    .finally(notifyPaymentUpdated);
}

export default function BuyCreditsModal({ onClose, onPaymentSuccess }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const user = useSelector(selectUser);
  const onCloseRef = useRef(onClose);
  const onSuccessRef = useRef(onPaymentSuccess);

  const [packs, setPacks] = useState([]);
  const [configured, setConfigured] = useState(false);
  const [keyId, setKeyId] = useState(paymentConfig.razorpayKeyId);
  const [loadingPacks, setLoadingPacks] = useState(true);
  const [statusMessage, setStatusMessage] = useState("");
  const [statusTone, setStatusTone] = useState("default");
  const [activePackId, setActivePackId] = useState(null);

  // "select" | "success" | "failed" | "cancelled"
  const [view, setView] = useState("select");
  const [receipt, setReceipt] = useState(null);
  const [failureInfo, setFailureInfo] = useState(null);

  // The dialog is closed while Razorpay Checkout is up: an open modal sits in the
  // browser's top layer and makes the rest of the page, Checkout included, inert.
  const [inCheckout, setInCheckout] = useState(false);
  const checkoutOutcomeRef = useRef(null);

  useEffect(() => {
    onCloseRef.current = onClose;
    onSuccessRef.current = onPaymentSuccess;
  });

  useEffect(() => {
    let active = true;

    api
      .get("/api/payment/packs", { timeout: ORDER_TIMEOUT_MS })
      .then(({ data }) => {
        if (!active) return;
        const isConfigured = Boolean(data?.configured);
        setPacks(Array.isArray(data?.packs) ? data.packs : []);
        setConfigured(isConfigured);
        setKeyId(data?.keyId || paymentConfig.razorpayKeyId);
        if (!isConfigured) {
          setStatusTone("destructive");
          setStatusMessage(
            data?.message ||
              "Online payments are currently unavailable. Please try again later.",
          );
        }
      })
      .catch((error) => {
        if (!active) return;
        const data = error.response?.data;
        if (Array.isArray(data?.packs)) {
          setPacks(data.packs);
        }
        setConfigured(false);
        setStatusTone("destructive");
        setStatusMessage(
          data?.message ||
            "Online payments are currently unavailable. Please try again later.",
        );
      })
      .finally(() => {
        if (active) setLoadingPacks(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleTryAgain = () => {
    setView("select");
    setFailureInfo(null);
    setStatusMessage("");
    setStatusTone("default");
    setActivePackId(null);
  };

  const handleStartInterview = () => {
    try {
      sessionStorage.removeItem("activeInterviewId");
    } catch {
      // sessionStorage unavailable
    }
    onCloseRef.current();
    navigate("/interview");
  };

  const handlePurchase = async (pack) => {
    if (!configured || activePackId) return;

    setActivePackId(pack.id);
    setStatusMessage("");
    setStatusTone("default");
    setFailureInfo(null);

    try {
      const scriptReady = await loadRazorpayCheckoutScript();
      if (!scriptReady || !window.Razorpay) {
        throw new Error("Could not load Razorpay Checkout. Please check your connection.");
      }

      const { data: orderData } = await api.post(
        "/api/payment/create-order",
        { packId: pack.id },
        { timeout: ORDER_TIMEOUT_MS },
      );

      const checkoutKeyId = orderData?.keyId || paymentConfig.razorpayKeyId;
      if (!orderData?.orderId || !checkoutKeyId) {
        throw new Error("Payment checkout could not be initialized. Missing order or key ID.");
      }

      checkoutOutcomeRef.current = null;

      const options = {
        key: checkoutKeyId,
        amount: orderData.amount,
        currency: orderData.currency || "INR",
        name: appConfig.brandName || "PrepVisor",
        description: `${pack.name} — ${pack.credits} Interview Credits`,
        order_id: orderData.orderId,
        prefill: {
          name: user?.name || "",
          email: orderData.prefill?.email || user?.email || "",
        },
        theme: {
          color: "#08090a",
        },
        modal: {
          ondismiss: () => {
            setInCheckout(false);
            setActivePackId(null);
            if (checkoutOutcomeRef.current) return;
            checkoutOutcomeRef.current = "cancelled";
            const msg = "Checkout cancelled. No money was deducted from your account.";
            setFailureInfo({
              packName: pack.name,
              amountInr: pack.amountInr,
              orderId: orderData.orderId,
              reason: msg,
              code: "USER_CANCELLED",
            });
            setView("cancelled");
            setStatusTone("default");
            setStatusMessage(msg);
            toast.info(msg);
            reportClientPaymentEvent({
              razorpay_order_id: orderData.orderId,
              status: "cancelled",
              error_code: "USER_CANCELLED",
              error_reason: "Checkout was cancelled by the user.",
            });
          },
        },
        handler: async (response) => {
          checkoutOutcomeRef.current = "submitted";
          setInCheckout(false);
          setView("select");
          setFailureInfo(null);
          setStatusTone("default");
          setStatusMessage("Verifying your payment…");
          try {
            const { data: verifyData } = await api.post("/api/payment/verify", {
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            }, { timeout: VERIFY_TIMEOUT_MS });

            let newBalance = verifyData?.credits;
            if (user && typeof verifyData?.credits === "number") {
              dispatch(setUserData({ ...user, credits: verifyData.credits }));
            } else {
              const { data: refreshed } = await api.get("/api/user/current-user");
              dispatch(setUserData(refreshed));
              newBalance = refreshed?.credits;
            }

            const creditsAdded =
              typeof verifyData?.creditsAdded === "number"
                ? verifyData.creditsAdded
                : verifyData?.alreadyProcessed
                  ? 0
                  : pack.credits;

            const receiptData = {
              alreadyProcessed: Boolean(verifyData?.alreadyProcessed),
              packName: verifyData?.packName || pack.name,
              amountInr: verifyData?.amountInr ?? pack.amountInr,
              currency: verifyData?.currency || "INR",
              creditsAdded,
              newBalance: newBalance ?? user?.credits ?? 0,
              orderId: verifyData?.orderId || response.razorpay_order_id,
              paymentId: verifyData?.paymentId || response.razorpay_payment_id,
            };

            setReceipt(receiptData);
            setView("success");
            setStatusMessage("");
            onSuccessRef.current?.(receiptData);

            if (receiptData.alreadyProcessed) {
              toast.success("Payment verified! Your credit balance is already up to date.");
            } else {
              toast.success(`Payment verified! +${creditsAdded} credits added to your account.`);
            }
          } catch (verifyError) {
            const msg =
              verifyError.response?.data?.message ||
              "Payment verification failed. Contact support if you were charged.";
            setFailureInfo({
              packName: pack.name,
              amountInr: pack.amountInr,
              orderId: response.razorpay_order_id || orderData.orderId,
              paymentId: response.razorpay_payment_id || null,
              reason: msg,
              code: "VERIFY_FAILED",
            });
            setView("failed");
            setStatusTone("destructive");
            setStatusMessage(msg);
            toast.error(msg);
          } finally {
            setActivePackId(null);
            notifyPaymentUpdated();
          }
        },
      };

      const checkout = new window.Razorpay(options);
      checkout.on("payment.failed", (failure) => {
        checkoutOutcomeRef.current = "failed";
        const code = failure?.error?.code || "PAYMENT_FAILED";
        const reason =
          failure?.error?.description ||
          "Payment could not be completed. No money was deducted (if debited, it will be auto-refunded).";
        const paymentId = failure?.error?.metadata?.payment_id || null;
        setFailureInfo({
          packName: pack.name,
          amountInr: pack.amountInr,
          orderId: failure?.error?.metadata?.order_id || orderData.orderId,
          paymentId,
          reason,
          code,
        });
        setView("failed");
        setStatusTone("destructive");
        setStatusMessage(reason);
        toast.error(reason);
        reportClientPaymentEvent({
          razorpay_order_id: orderData.orderId,
          razorpay_payment_id: paymentId,
          status: "failed",
          error_code: code,
          error_reason: reason,
        });
      });
      setInCheckout(true);
      // Let the dialog leave the top layer before Checkout mounts.
      await new Promise((resolve) => setTimeout(resolve, 0));
      checkout.open();
      reportClientPaymentEvent({
        razorpay_order_id: orderData.orderId,
        status: "checkout_opened",
      });
    } catch (error) {
      setInCheckout(false);
      notifyPaymentUpdated();
      const msg =
        error.code === "ECONNABORTED"
          ? "Payment request timed out. Please try again."
          : error.response?.data?.message ||
            error.message ||
            "Unable to start checkout right now.";
      setStatusTone("destructive");
      setStatusMessage(msg);
      toast.error(msg);
      setActivePackId(null);
    }
  };

  return (
    <Dialog open={!inCheckout} onOpenChange={(open) => { if (!open) onCloseRef.current(); }}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto p-6 sm:p-8">
        {view === "success" && receipt ? (
          <div key="success" className="reveal space-y-6">
            <DialogHeader>
              <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="size-5" aria-hidden="true" />
                <span className="text-xs font-semibold uppercase tracking-wide">
                  {receipt.alreadyProcessed ? "Payment verified" : "Payment successful"}
                </span>
              </div>
              <DialogTitle>
                {receipt.alreadyProcessed
                  ? "Your credits are already up to date"
                  : `+${receipt.creditsAdded} credits added!`}
              </DialogTitle>
              <DialogDescription>
                Receipt for your {receipt.packName} purchase. Credits never expire.
              </DialogDescription>
            </DialogHeader>

            <dl className="grid grid-cols-1 gap-4 rounded-[var(--radius-md)] border border-border bg-muted/30 p-5 sm:grid-cols-2">
              <div>
                <dt className="text-xs font-medium text-muted-foreground">Amount paid</dt>
                <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-foreground">
                  &#8377;{receipt.amountInr}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-muted-foreground">Credits added</dt>
                <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-foreground">
                  +{receipt.creditsAdded}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-muted-foreground">New balance</dt>
                <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-foreground">
                  {receipt.newBalance} credits
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-muted-foreground">Pack</dt>
                <dd className="mt-1 text-sm font-medium text-foreground">{receipt.packName}</dd>
              </div>
              <div className="sm:col-span-2 border-t border-border pt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-medium text-muted-foreground">Order ID</dt>
                  <dd className="mt-1 break-all font-mono text-xs text-foreground">
                    {receipt.orderId}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-muted-foreground">Payment ID</dt>
                  <dd className="mt-1 break-all font-mono text-xs text-foreground">
                    {receipt.paymentId}
                  </dd>
                </div>
              </div>
            </dl>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  render={
                    <Link to="/profile#payments" onClick={() => onCloseRef.current()} />
                  }
                >
                  View payment history
                </Button>
                <Button type="button" variant="ghost" onClick={() => onCloseRef.current()}>
                  Done
                </Button>
              </div>
              <Button type="button" onClick={handleStartInterview}>
                Start Mock Interview
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        ) : view === "failed" || view === "cancelled" ? (
          <div key="failed" className="reveal space-y-6">
            <DialogHeader>
              <div
                className={`flex items-center gap-2 ${
                  view === "failed" ? "text-destructive" : "text-muted-foreground"
                }`}
              >
                {view === "failed" ? (
                  <XCircle className="size-5" aria-hidden="true" />
                ) : (
                  <AlertCircle className="size-5" aria-hidden="true" />
                )}
                <span className="text-xs font-semibold uppercase tracking-wide">
                  {view === "failed" ? "Payment failed" : "Payment cancelled"}
                </span>
              </div>
              <DialogTitle>
                {view === "failed" ? "We couldn't complete your payment" : "Checkout was cancelled"}
              </DialogTitle>
              <DialogDescription>
                No money was deducted from your account. If any amount was temporarily debited,
                your bank or Razorpay will automatically refund it within 5–7 business days.
              </DialogDescription>
            </DialogHeader>

            {failureInfo && (
              <Alert variant={view === "failed" ? "destructive" : "default"} role="status">
                <AlertCircle className="size-4" aria-hidden="true" />
                <AlertDescription className="space-y-1">
                  <p>{failureInfo.reason}</p>
                  {failureInfo.orderId && (
                    <p className="font-mono text-xs opacity-80">
                      Order ID: {failureInfo.orderId}
                    </p>
                  )}
                </AlertDescription>
              </Alert>
            )}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={() => onCloseRef.current()}>
                Close
              </Button>
              <Button type="button" onClick={handleTryAgain}>
                <RotateCcw className="size-4" aria-hidden="true" />
                Try Again
              </Button>
            </div>
          </div>
        ) : (
          <div key="packs" className="reveal grid gap-6">
            <DialogHeader>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-medium text-primary">Credit packs</p>
                {configured && keyId?.startsWith("rzp_test_") && (
                  <Badge variant="secondary">Test Mode</Badge>
                )}
              </div>
              <DialogTitle>Buy interview credits</DialogTitle>
              <DialogDescription className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>
                  Current balance:{" "}
                  <span className="font-semibold tabular-nums text-foreground">
                    {user?.credits ?? 0} credits
                  </span>
                </span>
                <span aria-hidden="true">·</span>
                <span>Each mock interview uses 50 credits.</span>
              </DialogDescription>
            </DialogHeader>

            {statusMessage && (
              <Alert variant={statusTone} role={statusTone === "destructive" ? "alert" : "status"}>
                <AlertCircle className="size-4" aria-hidden="true" />
                <AlertDescription>{statusMessage}</AlertDescription>
              </Alert>
            )}

            <div>
              {loadingPacks ? (
                <div
                  className="grid grid-cols-1 gap-4 md:grid-cols-3"
                  role="status"
                  aria-label="Loading credit packs"
                >
                  {[0, 1, 2].map((idx) => (
                    <Skeleton key={idx} className="h-60 w-full" />
                  ))}
                </div>
              ) : packs.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  {packs.map((pack) => {
                    const isProcessing = activePackId === pack.id;
                    const interviews = pack.interviews ?? Math.floor(pack.credits / 50);
                    const badgeLabel = pack.badge || (pack.highlight ? "Most Popular" : null);
                    const perInterview = formatPricePerInterview(pack.amountInr, pack.credits);

                    return (
                      <div
                        key={pack.id}
                        className={`flex min-w-0 flex-col justify-between rounded-[var(--radius-md)] bg-[var(--surface-elevated)] p-5 shadow-[var(--shadow-sm)] ring-1 transition-[box-shadow,transform] duration-[var(--motion-fast)] ease-[var(--motion-ease)] ${
                          pack.highlight
                            ? "beam ring-2 ring-primary shadow-[var(--shadow-md)]"
                            : "ring-border hover:-translate-y-0.5"
                        }`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="min-w-0 break-words text-sm font-semibold text-foreground">{pack.name}</h3>
                            {badgeLabel && (
                              <Badge variant={pack.highlight ? "default" : "secondary"}>
                                {badgeLabel}
                              </Badge>
                            )}
                          </div>

                          <div className="mt-4 flex items-baseline gap-1.5">
                            <span className="text-3xl font-semibold tracking-[-0.02em] tabular-nums text-foreground">
                              &#8377;{pack.amountInr}
                            </span>
                            <span className="text-xs text-muted-foreground">one-time</span>
                          </div>

                          <p className="mt-2 text-xs font-medium tabular-nums text-primary">
                            {pack.credits} credits{" "}
                            <span className="font-normal text-muted-foreground">
                              ({interviews} interviews · {perInterview}/interview)
                            </span>
                          </p>

                          <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">
                            {pack.description}
                          </p>
                        </div>

                        <Button
                          type="button"
                          variant={pack.highlight ? "default" : "outline"}
                          onClick={() => handlePurchase(pack)}
                          disabled={!configured || Boolean(activePackId)}
                          aria-label={`Buy ${pack.name} for ₹${pack.amountInr}`}
                          className="mt-5 w-full"
                        >
                          {isProcessing ? (
                            <>
                              <Spinner className="size-3.5" />
                              {statusMessage ? "Verifying…" : "Opening checkout…"}
                            </>
                          ) : (
                            <>
                              <CreditCard className="size-3.5" aria-hidden="true" />
                              {configured ? `Pay ₹${pack.amountInr}` : "Unavailable"}
                            </>
                          )}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              ) : !statusMessage ? (
                <Alert variant="destructive" role="alert">
                  <AlertCircle className="size-4" aria-hidden="true" />
                  <AlertDescription>
                    No credit packs are currently available. Please try again later.
                  </AlertDescription>
                </Alert>
              ) : null}
            </div>

            <Separator />

            <div className="flex flex-col gap-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span>Secured by Razorpay. Credits never expire.</span>
              </div>
              <div className="flex items-center gap-3">
                <Link
                  to="/profile#payments"
                  onClick={() => onCloseRef.current()}
                  className="text-link hover:underline"
                >
                  Payment History
                </Link>
                <span aria-hidden="true">·</span>
                <Link
                  to="/refund-policy"
                  onClick={() => onCloseRef.current()}
                  className="text-link hover:underline"
                >
                  Refund Policy
                </Link>
                <span aria-hidden="true">·</span>
                <Link
                  to="/terms-of-service"
                  onClick={() => onCloseRef.current()}
                  className="text-link hover:underline"
                >
                  Terms
                </Link>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
