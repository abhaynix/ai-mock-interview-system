import React from "react";
import { buildStyles, CircularProgressbar } from "react-circular-progressbar";
import "react-circular-progressbar/dist/styles.css";

function Timer({ timeLeft = 0, totalTime = 0 }) {
  // A countdown can tick past zero or arrive as NaN mid-transition; clamp once
  // so the ring, the label and the aria values never disagree.
  const validTimeLeft = Number.isFinite(timeLeft) ? Math.max(0, Math.ceil(timeLeft)) : 0;
  const validTotalTime = Number.isFinite(totalTime) ? Math.max(0, totalTime) : 0;

  const percentage =
    validTotalTime > 0 ? Math.min(100, (validTimeLeft / validTotalTime) * 100) : 0;
  const isCritical = validTimeLeft > 0 && validTimeLeft <= 5;
  const isLowTime = validTimeLeft > 0 && validTimeLeft < 15;
  const color = isCritical ? "#ef4444" : isLowTime ? "#f59e0b" : "#10b981";

  // Announce only at a few thresholds; a per-second live region is noisy.
  const announcement = [30, 15, 10, 5].includes(validTimeLeft)
    ? `${validTimeLeft} seconds remaining`
    : "";

  return (
    <div
      role="timer"
      aria-valuenow={validTimeLeft}
      aria-valuemin={0}
      aria-valuemax={validTotalTime}
      aria-valuetext={`${validTimeLeft} seconds remaining`}
      className="relative w-20 h-20 tabular-nums"
    >
      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>
      <CircularProgressbar
        value={percentage}
        text={`${validTimeLeft}s`}
        styles={buildStyles({
          textSize: "28px",
          pathColor: color,
          textColor: color,
          trailColor: "rgba(156, 163, 175, 0.25)",
          pathTransitionDuration: 0.5,
        })}
      />
    </div>
  );
}

export default Timer;
