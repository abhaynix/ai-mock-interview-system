import { useEffect, useState } from "react";
import { CreditCard, Receipt } from "lucide-react";
import api from "../api";
import { EmptyState, ErrorState, LoadingState } from "@/components/shared/StateBlocks";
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

export default function PaymentHistoryCard({ onBuyCredits, refreshKey = 0 }) {
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retryCount, setRetryCount] = useState(0);

  const handleRetry = () => {
    setLoading(true);
    setError("");
    setRetryCount((count) => count + 1);
  };

  useEffect(() => {
    let active = true;

    api
      .get("/api/payment/history")
      .then(({ data }) => {
        if (!active) return;
        setPayments(Array.isArray(data?.payments) ? data.payments : []);
        setError("");
      })
      .catch(() => {
        if (!active) return;
        setError("Could not load your payment history.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [refreshKey, retryCount]);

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
          <LoadingState label="Loading payment history…" className="border-0 py-8" />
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
                  <th className="px-6 py-3">Date</th>
                  <th className="px-4 py-3">Pack</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">Credits</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-6 py-3">Payment ID</th>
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
                    <tr key={payment.id} className="hover:bg-muted/20 transition-colors">
                      <td className="px-6 py-3.5 font-mono text-xs tabular-nums text-muted-foreground whitespace-nowrap">
                        {payment.createdAt
                          ? new Date(payment.createdAt).toLocaleDateString()
                          : "—"}
                      </td>
                      <td className="px-4 py-3.5 font-medium text-foreground whitespace-nowrap">
                        {payment.packName}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-foreground whitespace-nowrap">
                        &#8377;{amountInr}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-foreground whitespace-nowrap">
                        {payment.status === "paid" ? `+${payment.credits}` : payment.credits}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <Badge variant={badge.variant} className={badge.className}>
                          {badge.label}
                        </Badge>
                      </td>
                      <td className="px-6 py-3.5 font-mono text-xs text-muted-foreground whitespace-nowrap">
                        {payment.razorpayPaymentId || "—"}
                      </td>
                    </tr>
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
