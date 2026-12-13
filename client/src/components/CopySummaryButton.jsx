import { useEffect, useState } from "react";
import { formatReportSummary } from "../utils/reportHistory";

function CopySummaryButton({ entry }) {
  const [status, setStatus] = useState("idle");

  useEffect(() => {
    if (status === "idle") return;
    const timer = setTimeout(() => setStatus("idle"), 2500);
    return () => clearTimeout(timer);
  }, [status]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(formatReportSummary(entry));
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  };

  return (
    <button
      type="button"
      onClick={copy}
      aria-live="polite"
      className="min-h-11 px-5 rounded-xl border border-emerald-500 text-sm font-semibold text-emerald-700 hover:bg-emerald-50 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer"
    >
      {status === "copied" ? "Copied" : status === "failed" ? "Copy failed" : "Copy Report Summary"}
    </button>
  );
}

export default CopySummaryButton;
