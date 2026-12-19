import { memo } from "react";
import { Progress } from "@/components/ui/progress";

function Timer({ timeLeft = 0, totalTime = 0 }) {
  const validTimeLeft = Number.isFinite(timeLeft) ? Math.max(0, Math.ceil(timeLeft)) : 0;
  const validTotalTime = Number.isFinite(totalTime) ? Math.max(0, totalTime) : 0;

  const percentage =
    validTotalTime > 0 ? Math.min(100, (validTimeLeft / validTotalTime) * 100) : 0;
  const isCritical = validTimeLeft > 0 && validTimeLeft <= 5;
  const isLowTime = validTimeLeft > 0 && validTimeLeft < 15;

  const toneClass = isCritical
    ? "text-destructive"
    : isLowTime
      ? "text-primary"
      : "text-foreground";

  const announcement = [30, 15, 10, 5].includes(validTimeLeft)
    ? `${validTimeLeft} seconds remaining`
    : "";

  const mins = Math.floor(validTimeLeft / 60);
  const secs = validTimeLeft % 60;
  const formatted = mins > 0 ? `${mins}:${String(secs).padStart(2, "0")}` : `${secs}s`;

  return (
    <div
      role="timer"
      aria-valuenow={validTimeLeft}
      aria-valuemin={0}
      aria-valuemax={validTotalTime}
      aria-valuetext={`${validTimeLeft} seconds remaining`}
      className="w-full space-y-2 tabular-nums"
    >
      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>
      <div className="flex items-baseline justify-between">
        <span className="text-xs font-medium text-muted-foreground">
          Time remaining
        </span>
        <span className={`text-2xl font-semibold tracking-[-0.02em] tabular-nums ${toneClass}`}>{formatted}</span>
      </div>
      <Progress value={percentage} className="h-2" />
    </div>
  );
}

// Props are primitives and the parent re-renders on every speech transcript
// update, so skip renders when the displayed second has not changed.
export default memo(Timer);
