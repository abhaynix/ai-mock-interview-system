import { useMemo, useState } from "react";
import { formatShortDate } from "../../utils/adminFormat";

function InterviewTrendChart({ series7d = [], series30d = [] }) {
  const [range, setRange] = useState("7d");
  const [hoveredIndex, setHoveredIndex] = useState(null);

  const data = range === "30d" ? series30d : series7d;

  const { maxVal, totalStarted, totalCompleted } = useMemo(() => {
    let max = 1;
    let started = 0;
    let completed = 0;
    for (const point of data) {
      const s = Number(point.started || 0);
      const c = Number(point.completed || 0);
      if (s > max) max = s;
      if (c > max) max = c;
      started += s;
      completed += c;
    }
    return {
      maxVal: Math.max(4, Math.ceil(max / 2) * 2),
      totalStarted: started,
      totalCompleted: completed,
    };
  }, [data]);

  const completionPct =
    totalStarted > 0 ? Math.round((totalCompleted / totalStarted) * 100) : 0;

  const width = 680;
  const height = 230;
  const padLeft = 36;
  const padRight = 14;
  const padTop = 18;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const step = data.length > 0 ? plotW / data.length : plotW;
  const groupW = Math.min(34, Math.max(6, step * 0.68));
  const barGap = range === "30d" ? 1 : 3;
  const barW = Math.max(2, (groupW - barGap) / 2);

  const yTicks = [0, Math.round(maxVal / 2), maxVal];
  const labelStride = range === "30d" ? 5 : 1;

  const hovered =
    hoveredIndex !== null && data[hoveredIndex] ? data[hoveredIndex] : null;

  return (
    <section
      aria-label="Interview Volume Trend"
      className="border border-border bg-card p-5 sm:p-6"
    >
      <div className="flex flex-col gap-4 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-mono text-[0.6875rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
            Interview Activity · UTC Daily
          </p>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h2 className="font-montserrat text-base font-semibold text-foreground">
              Started vs. Completed
            </h2>
            <p className="font-mono text-xs text-muted-foreground tabular-nums">
              {totalStarted} started · {totalCompleted} completed ({completionPct}%)
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-4">
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="size-2.5 bg-foreground/25 dark:bg-foreground/30" />
              Started
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="size-2.5 bg-primary" />
              Completed
            </span>
          </div>

          <div
            role="group"
            aria-label="Chart range"
            className="inline-flex shrink-0 border border-border bg-background"
          >
            <button
              type="button"
              onClick={() => {
                setRange("7d");
                setHoveredIndex(null);
              }}
              aria-pressed={range === "7d"}
              className={`whitespace-nowrap px-3 py-1.5 font-mono text-xs font-semibold transition-colors ${
                range === "7d"
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              7 Days
            </button>
            <button
              type="button"
              onClick={() => {
                setRange("30d");
                setHoveredIndex(null);
              }}
              aria-pressed={range === "30d"}
              className={`whitespace-nowrap border-l border-border px-3 py-1.5 font-mono text-xs font-semibold transition-colors ${
                range === "30d"
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              30 Days
            </button>
          </div>
        </div>
      </div>

      <div className="mt-4">
        <div className="mb-2 flex min-h-5 items-center justify-between text-xs text-muted-foreground">
          {hovered ? (
            <span className="font-mono tabular-nums text-foreground">
              {formatShortDate(hovered.date)}: {hovered.started} started ·{" "}
              {hovered.completed} completed
            </span>
          ) : (
            <span>Hover or focus any day bar for exact counts.</span>
          )}
          <span className="font-mono text-[0.6875rem] uppercase tracking-[0.12em]">
            Window: {range === "30d" ? "Last 30d" : "Last 7d"}
          </span>
        </div>

        <div className="w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label={`Daily started and completed interviews over the last ${
              range === "30d" ? "30" : "7"
            } days`}
            className="h-auto w-full min-w-[520px] select-none"
          >
            {yTicks.map((tick) => {
              const y = padTop + plotH - (tick / maxVal) * plotH;
              return (
                <g key={tick}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={width - padRight}
                    y2={y}
                    className="stroke-border"
                    strokeDasharray={tick === 0 ? undefined : "3 3"}
                    strokeWidth="1"
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    className="fill-muted-foreground font-mono text-[10px]"
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            {data.map((point, idx) => {
              const xCenter = padLeft + idx * step + step / 2;
              const startH = (Number(point.started || 0) / maxVal) * plotH;
              const compH = (Number(point.completed || 0) / maxVal) * plotH;
              const xStart = xCenter - groupW / 2;
              const xComp = xStart + barW + barGap;
              const isHovered = hoveredIndex === idx;
              const showLabel =
                idx % labelStride === 0 || idx === data.length - 1;

              return (
                <g
                  key={point.date}
                  tabIndex={0}
                  onMouseEnter={() => setHoveredIndex(idx)}
                  onMouseLeave={() => setHoveredIndex(null)}
                  onFocus={() => setHoveredIndex(idx)}
                  onBlur={() => setHoveredIndex(null)}
                  className="cursor-pointer outline-none"
                >
                  <rect
                    x={padLeft + idx * step}
                    y={padTop}
                    width={step}
                    height={plotH}
                    className={
                      isHovered ? "fill-muted/60" : "fill-transparent"
                    }
                  />
                  <rect
                    x={xStart}
                    y={padTop + plotH - startH}
                    width={barW}
                    height={Math.max(startH, point.started > 0 ? 2 : 0)}
                    className="fill-foreground/25 dark:fill-foreground/35 transition-opacity"
                  />
                  <rect
                    x={xComp}
                    y={padTop + plotH - compH}
                    width={barW}
                    height={Math.max(compH, point.completed > 0 ? 2 : 0)}
                    className="fill-primary transition-opacity"
                  />
                  {showLabel && (
                    <text
                      x={xCenter}
                      y={height - 10}
                      textAnchor="middle"
                      className="fill-muted-foreground font-mono text-[10px]"
                    >
                      {formatShortDate(point.date)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </section>
  );
}

export default InterviewTrendChart;
