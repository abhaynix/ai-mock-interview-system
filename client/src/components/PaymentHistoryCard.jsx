import { Fragment, useEffect, useState } from "react";
import { CreditCard, Receipt } from "lucide-react";
import api from "../api";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/shared/StateBlocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

function getStatusBadge(status) {
  switch (status) {
    case "paid":
      return {
        label: "Paid",
        variant: "outline",
        className: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
      };
    case "failed":
      return {
        label: "Failed",
        variant: "destructive",
        className: "",
      };
    case "cancelled":
      return {
        label: "Cancelled",
        variant: "secondary",
        className: "",
      };
    default:
      return {
        label: "Pending",
        variant: "outline",
        className: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400",
      };
  }
}

const STEP_LABELS = {
  payment_initiated: "Attempt started",
  payment_order_created: "Order created",
  payment_checkout_opened: "Checkout opened",
  payment_webhook_verified: "Webhook verified",
  payment_succeeded: "Credits added",
  payment_failed: "Payment failed",
  payment_cancelled: "Checkout cancelled",
};

const POLL_INTERVAL_MS = 4000;
const MAX_POLLS = 15;

export default function PaymentHistoryCard({ onBuyCredits, refreshKey = 0 }) {
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retryCount, setRetryCount] = useState(0);
  const [expandedId, setExpandedId] = useState(null);
  const [updateCount, setUpdateCount] = useState(0);

  useEffect(() => {
    const onUpdate = () => setUpdateCount((count) => count + 1);
    window.addEventListener("payment:updated", onUpdate);
    return () => window.removeEventListener("payment:updated", onUpdate);
  }, []);

  const handleRetry = () => {
    setLoading(true);
    setError("");
    setRetryCount((count) => count + 1);
  };

  useEffect(() => {
    let active = true;
    let timer;
    let polls = 0;

    const load = () =>
      api
        .get("/api/payment/history")
        .then(({ data }) => {
          if (!active) return;
          const rows = Array.isArray(data?.payments) ? data.payments : [];
          setPayments(rows);
          setError("");
          // A webhook can settle an order after the browser is done with it.
          const pending = rows.some(
            (row) =>
              row.status === "created" &&
              Date.now() - new Date(row.createdAt).getTime() < 15 * 60 * 1000,
          );
          if (pending && polls++ < MAX_POLLS) timer = setTimeout(load, POLL_INTERVAL_MS);
        })
        .catch(() => {
          if (active) setError("Could not load your payment history.");
        })
        .finally(() => {
          if (active) setLoading(false);
        });

    load();

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [refreshKey, retryCount, updateCount]);

  return (
    <Card id="payments" className="scroll-mt-24">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>Payment history</CardTitle>
          <CardDescription>
            Past credit pack purchases and checkout attempts.
          </CardDescription>
        </div>
        {typeof onBuyCredits === "function" && (
          <Button type="button" variant="outline" size="sm" onClick={onBuyCredits}>
            <CreditCard className="size-3.5" aria-hidden="true" />
            Buy Credits (from ₹19)
          </Button>
        )}
      </CardHeader>

      <CardContent className="p-0">
        {loading ? (
          <SkeletonRows rows={3} label="Loading payment history…" />
        ) : error ? (
          <div className="p-6">
            <ErrorState message={error} onRetry={handleRetry} />
          </div>
        ) : payments.length === 0 ? (
          <EmptyState
            icon={Receipt}
            title="No payments yet"
            description="When you purchase a credit pack, your receipts and transaction IDs will appear here."
            className="border-0 py-10"
            action={
              typeof onBuyCredits === "function" ? (
                <Button type="button" onClick={onBuyCredits}>
                  <CreditCard className="size-4" aria-hidden="true" />
                  Buy Credits (from ₹19)
                </Button>
              ) : null
            }
          />
        ) : (
          <div className="overflow-x-auto border-t border-border">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <thead className="bg-muted/40 text-xs font-semibold text-muted-foreground">
                <tr>
                  <th className="px-3 py-3">Date</th>
                  <th className="px-3 py-3">Plan</th>
                  <th className="px-3 py-3 text-right">Amount</th>
                  <th className="px-3 py-3 text-right">Credits</th>
                  <th className="px-3 py-3">Email</th>
                  <th className="px-3 py-3">Order / Payment ID</th>
                  <th className="px-3 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {payments.map((payment) => {
                  const badge = getStatusBadge(payment.status);
                  const amountInr =
                    typeof payment.amountInr === "number"
                      ? payment.amountInr
                      : Math.round((payment.amountPaise || 0) / 100);

                  return (
                    <Fragment key={payment.id}>
                    <tr className="hover:bg-muted/20 transition-colors">
                      <td className="px-3 py-3.5 font-mono text-xs tabular-nums text-muted-foreground">
                        {payment.createdAt
                          ? new Date(payment.createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
                          : "—"}
                      </td>
                      <td className="px-3 py-3.5 font-medium text-foreground">
                        {payment.packName}
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono tabular-nums text-foreground whitespace-nowrap">
                        &#8377;{amountInr}
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono tabular-nums text-foreground whitespace-nowrap">
                        {payment.status === "paid" ? `+${payment.credits}` : payment.credits}
                      </td>
                      <td className="px-3 py-3.5 text-xs text-muted-foreground break-all">
                        {payment.email || "—"}
                      </td>
                      <td className="px-3 py-3.5 font-mono text-xs text-muted-foreground break-all">
                        <div>{payment.razorpayOrderId || "—"}</div>
                        {payment.razorpayPaymentId && <div>{payment.razorpayPaymentId}</div>}
                      </td>
                      <td className="px-3 py-3.5 whitespace-nowrap">
                        <Badge variant={badge.variant} className={badge.className}>
                          {badge.label}
                        </Badge>
                        <Button
                          type="button"
                          variant="link"
                          size="xs"
                          className="mt-1 flex px-0"
                          aria-expanded={expandedId === payment.id}
                          onClick={() =>
                            setExpandedId(expandedId === payment.id ? null : payment.id)
                          }
                        >
                          {expandedId === payment.id ? "Hide steps" : "Show steps"}
                        </Button>
                      </td>
                    </tr>
                    {expandedId === payment.id && (
                      <tr className="bg-muted/20">
                        <td colSpan={7} className="px-6 py-3.5">
                          {payment.steps?.length ? (
                            <ol className="space-y-1.5 text-xs">
                              {payment.steps.map((step, index) => (
                                <li key={`${step.name}-${index}`} className="flex flex-wrap gap-x-3">
                                  <span className="font-mono tabular-nums text-muted-foreground">
                                    {new Date(step.at).toLocaleTimeString()}
                                  </span>
                                  <span className="font-medium text-foreground">
                                    {STEP_LABELS[step.name] || step.name}
                                  </span>
                                  {step.reason && (
                                    <span className="text-muted-foreground">{step.reason}</span>
                                  )}
                                </li>
                              ))}
                            </ol>
                          ) : (
                            <p className="text-xs text-muted-foreground">
                              {payment.errorReason || "No step details recorded."}
                            </p>
                          )}
                        </td>
                      </tr>
                    )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
