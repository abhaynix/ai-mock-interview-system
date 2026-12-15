import { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { X, CreditCard, ShieldCheck, AlertCircle } from "lucide-react";
import api from "../api";
import { appConfig } from "../config";
import { selectUser, setUserData } from "../redux/userSlice";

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
  const modalRef = useRef(null);
  const closeBtnRef = useRef(null);
  const triggerRef = useRef(document.activeElement);
  const onCloseRef = useRef(onClose);

  const [packs, setPacks] = useState([]);
  const [configured, setConfigured] = useState(false);
  const [loadingPacks, setLoadingPacks] = useState(true);
  const [statusMessage, setStatusMessage] = useState("");
  const [activePackId, setActivePackId] = useState(null);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    closeBtnRef.current?.focus();

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        onCloseRef.current();
      } else if (e.key === "Tab" && modalRef.current) {
        const focusables = modalRef.current.querySelectorAll(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    const triggerEl = triggerRef.current;
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (triggerEl && typeof triggerEl.focus === "function") {
        triggerEl.focus();
      }
    };
  }, []);

  useEffect(() => {
    let active = true;

    api
      .get("/api/payment/packs")
      .then(({ data }) => {
        if (!active) return;
        setPacks(Array.isArray(data?.packs) ? data.packs : []);
        setConfigured(Boolean(data?.configured));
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

      const options = {
        key: orderData.keyId,
        amount: orderData.amount,
        currency: orderData.currency || "INR",
        name: appConfig.name || "InterviewIQ.AI",
        description: `${pack.name} — ${pack.credits} Interview Credits`,
        order_id: orderData.orderId,
        prefill: {
          name: user?.name || "",
          email: user?.email || "",
        },
        theme: {
          color: "#059669",
        },
        modal: {
          ondismiss: () => {
            setActivePackId(null);
          },
        },
        handler: async (response) => {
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

            const added = verifyData?.creditsAdded || pack.credits;
            toast.success(`Payment verified! +${added} credits added to your account.`);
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
    <div
      onClick={() => onCloseRef.current()}
      className="fixed inset-0 z-[999] flex items-center justify-center bg-black/45 backdrop-blur-xs p-4 overflow-y-auto"
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="buy-credits-title"
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-3xl rounded-3xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 sm:p-8 shadow-xl my-auto"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
              Credit Packs
            </p>
            <h2
              id="buy-credits-title"
              className="mt-1 text-2xl font-semibold tracking-tight text-gray-900 dark:text-gray-100"
            >
              Buy Interview Credits
            </h2>
            <p className="mt-1.5 text-sm text-gray-600 dark:text-gray-400">
              Current balance:{" "}
              <span className="font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                {user?.credits ?? 0} credits
              </span>{" "}
              <span aria-hidden="true">·</span> Each mock interview uses 50 credits.
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={() => onCloseRef.current()}
            aria-label="Close Buy Credits modal"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-gray-900 dark:hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {statusMessage && (
          <div
            role="status"
            className="mt-5 flex items-start gap-2.5 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-sm text-amber-900 dark:text-amber-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{statusMessage}</span>
          </div>
        )}

        <div className="mt-6">
          {loadingPacks ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4" aria-label="Loading credit packs">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="h-56 rounded-2xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 animate-pulse"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {packs.map((pack) => {
                const isProcessing = activePackId === pack.id;
                const pricePerInterview = Math.round(pack.amountInr / (pack.credits / 50));

                return (
                  <div
                    key={pack.id}
                    className={`flex flex-col justify-between rounded-2xl border p-5 transition-colors ${
                      pack.highlight
                        ? "border-emerald-500 dark:border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/20"
                        : "border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900"
                    }`}
                  >
                    <div>
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">
                          {pack.name}
                        </h3>
                        {pack.highlight && (
                          <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                            Popular
                          </span>
                        )}
                      </div>

                      <div className="mt-4 flex items-baseline gap-1.5">
                        <span className="text-3xl font-semibold tracking-tight tabular-nums text-gray-900 dark:text-gray-100">
                          &#8377;{pack.amountInr}
                        </span>
                        <span className="text-xs text-gray-500 dark:text-gray-400">
                          one-time
                        </span>
                      </div>

                      <p className="mt-2 text-sm font-medium tabular-nums text-emerald-700 dark:text-emerald-400">
                        {pack.credits} credits{" "}
                        <span className="font-normal text-gray-500 dark:text-gray-400">
                          (&#8377;{pricePerInterview}/interview)
                        </span>
                      </p>

                      <p className="mt-2.5 text-xs leading-relaxed text-gray-600 dark:text-gray-400">
                        {pack.description}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => handlePurchase(pack)}
                      disabled={!configured || Boolean(activePackId)}
                      aria-label={`Buy ${pack.name} for ₹${pack.amountInr}`}
                      className={`mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900 ${
                        pack.highlight
                          ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                          : "bg-black dark:bg-gray-800 hover:bg-gray-800 dark:hover:bg-gray-700 text-white"
                      }`}
                    >
                      <CreditCard className="h-4 w-4" aria-hidden="true" />
                      {isProcessing
                        ? "Opening Checkout…"
                        : configured
                          ? `Pay ₹${pack.amountInr}`
                          : "Unavailable"}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="mt-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-gray-200 dark:border-gray-700 pt-4 text-xs text-gray-500 dark:text-gray-400">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>Secured by Razorpay. Credits never expire.</span>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to="/refund-policy"
              onClick={() => onCloseRef.current()}
              className="hover:text-emerald-600 dark:hover:text-emerald-400 hover:underline"
            >
              Refund Policy
            </Link>
            <span aria-hidden="true">·</span>
            <Link
              to="/terms-of-service"
              onClick={() => onCloseRef.current()}
              className="hover:text-emerald-600 dark:hover:text-emerald-400 hover:underline"
            >
              Terms of Service
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
