import { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { CreditCard, ShieldCheck, AlertCircle } from "lucide-react";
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

const RAZORPAY_SCRIPT_URL = "https://checkout.razorpay.com/v1/checkout.js";

let razorpayScriptPromise = null;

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
    const existing = document.querySelector(`script[src="${RAZORPAY_SCRIPT_URL}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve(Boolean(window.Razorpay)), { once: true });
      existing.addEventListener("error", () => {
        razorpayScriptPromise = null;
        resolve(false);
      }, { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = RAZORPAY_SCRIPT_URL;
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => {
      script.remove();
      razorpayScriptPromise = null;
      resolve(false);
    };
    document.body.appendChild(script);
  });

  return razorpayScriptPromise;
}

export default function BuyCreditsModal({ onClose }) {
  const dispatch = useDispatch();
  const user = useSelector(selectUser);
  const onCloseRef = useRef(onClose);

  const [packs, setPacks] = useState([]);
  const [configured, setConfigured] = useState(false);
  const [keyId, setKeyId] = useState(paymentConfig.razorpayKeyId);
  const [loadingPacks, setLoadingPacks] = useState(true);
  const [statusMessage, setStatusMessage] = useState("");
  const [activePackId, setActivePackId] = useState(null);
  const checkoutOutcomeRef = useRef(null);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    let active = true;

    api
      .get("/api/payment/packs")
      .then(({ data }) => {
        if (!active) return;
        const isConfigured = Boolean(data?.configured);
        setPacks(Array.isArray(data?.packs) ? data.packs : []);
        setConfigured(isConfigured);
        setKeyId(data?.keyId || paymentConfig.razorpayKeyId);
        if (!isConfigured) {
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

  const handlePurchase = async (pack) => {
    if (!configured || activePackId) return;

    setActivePackId(pack.id);
    setStatusMessage("");

    try {
      const scriptReady = await loadRazorpayCheckoutScript();
      if (!scriptReady || !window.Razorpay) {
        throw new Error("Could not load Razorpay Checkout. Please check your connection.");
      }

      const { data: orderData } = await api.post("/api/payment/create-order", {
        packId: pack.id,
      });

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
          email: user?.email || "",
        },
        theme: {
          color: "#08090a",
        },
        modal: {
          ondismiss: () => {
            setActivePackId(null);
            if (!checkoutOutcomeRef.current) {
              const msg = "Checkout cancelled. No credits were added or deducted.";
              setStatusMessage(msg);
              toast.info(msg);
            }
          },
        },
        handler: async (response) => {
          checkoutOutcomeRef.current = "submitted";
          try {
            const { data: verifyData } = await api.post("/api/payment/verify", {
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            });

            if (user && typeof verifyData?.credits === "number") {
              dispatch(setUserData({ ...user, credits: verifyData.credits }));
            } else {
              const { data: refreshed } = await api.get("/api/user/current-user");
              dispatch(setUserData(refreshed));
            }

            if (verifyData?.alreadyProcessed) {
              toast.success("Payment verified! Your credit balance is already up to date.");
            } else {
              const added =
                typeof verifyData?.creditsAdded === "number"
                  ? verifyData.creditsAdded
                  : pack.credits;
              toast.success(`Payment verified! +${added} credits added to your account.`);
            }
            onCloseRef.current();
          } catch (verifyError) {
            const msg =
              verifyError.response?.data?.message ||
              "Payment verification failed. Contact support if you were charged.";
            setStatusMessage(msg);
            toast.error(msg);
          } finally {
            setActivePackId(null);
          }
        },
      };

      const checkout = new window.Razorpay(options);
      checkout.on("payment.failed", (failure) => {
        checkoutOutcomeRef.current = "failed";
        const reason =
          failure?.error?.description ||
          "Payment could not be completed. No credits were deducted.";
        setStatusMessage(reason);
        toast.error(reason);
        setActivePackId(null);
      });
      checkout.open();
    } catch (error) {
      const msg =
        error.response?.data?.message ||
        error.message ||
        "Unable to start checkout right now.";
      setStatusMessage(msg);
      toast.error(msg);
      setActivePackId(null);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onCloseRef.current(); }}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto p-6 sm:p-8">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <p className="text-xs font-medium text-primary">
              Credit packs
            </p>
            {configured && keyId?.startsWith("rzp_test_") && (
              <Badge variant="secondary">Test Mode</Badge>
            )}
          </div>
          <DialogTitle>Buy interview credits</DialogTitle>
          <DialogDescription>
            Current balance:{" "}
            <span className="font-semibold tabular-nums text-foreground">
              {user?.credits ?? 0} credits
            </span>{" "}
            · Each mock interview uses 50 credits.
          </DialogDescription>
        </DialogHeader>

        {statusMessage && (
          <Alert role="status">
            <AlertCircle className="size-4" aria-hidden="true" />
            <AlertDescription>{statusMessage}</AlertDescription>
          </Alert>
        )}

        <div>
          {loadingPacks ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3" aria-label="Loading credit packs">
              {[0, 1, 2].map((idx) => (
                <Skeleton key={idx} className="h-56 w-full" />
              ))}
            </div>
          ) : packs.length > 0 ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {packs.map((pack) => {
                const isProcessing = activePackId === pack.id;
                const pricePerInterview = Math.round(pack.amountInr / (pack.credits / 50));

                return (
                  <div
                    key={pack.id}
                    className={`flex flex-col justify-between rounded-[var(--radius-md)] bg-[var(--surface-elevated)] p-5 shadow-[var(--shadow-sm)] ring-1 transition-all ${
                      pack.highlight ? "ring-primary shadow-[var(--shadow-md)]" : "ring-border"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-foreground">
                          {pack.name}
                        </h3>
                        {pack.highlight && <Badge variant="default">Popular</Badge>}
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
                          (&#8377;{pricePerInterview}/interview)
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
                      <CreditCard className="size-3.5" aria-hidden="true" />
                      {isProcessing
                        ? "Opening checkout…"
                        : configured
                          ? `Pay ₹${pack.amountInr}`
                          : "Unavailable"}
                    </Button>
                  </div>
                );
              })}
            </div>
          ) : !statusMessage ? (
            <p className="text-sm text-muted-foreground">
              No credit packs are currently available.
            </p>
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
              Terms of Service
            </Link>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
