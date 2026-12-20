import { useEffect, useRef, useState } from "react";
import { FileText, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

// Bento showcase: one interactive hero tile (question -> scored feedback) and two quiet
// supporting tiles. Everything is sample content, never real user data.

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const MEASURES = [
  { label: "Technical accuracy", score: 9 },
  { label: "Relevance", score: 9 },
  { label: "Completeness", score: 7 },
  { label: "Communication", score: 8 },
];

const PARSED = [
  { label: "Target role", value: "Frontend Engineer" },
  { label: "Experience", value: "3 years" },
  { label: "Project", value: "Realtime dashboard" },
  { label: "Skills", value: "React, TypeScript, Node.js" },
];

const tile =
  "min-w-0 overflow-hidden rounded-[var(--radius-xl)] border border-border bg-card text-card-foreground shadow-[var(--shadow-md)]";

function useInView() {
  const ref = useRef(null);
  const [seen, setSeen] = useState(
    () => typeof IntersectionObserver === "undefined" || prefersReducedMotion(),
  );
  useEffect(() => {
    const node = ref.current;
    if (!node || seen) return undefined;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setSeen(true);
          io.disconnect();
        }
      },
      { threshold: 0.3 },
    );
    io.observe(node);
    return () => io.disconnect();
  }, [seen]);
  return [ref, seen];
}

function ScoreTile() {
  // idle -> scoring -> scored
  const [phase, setPhase] = useState("idle");

  useEffect(() => {
    if (phase !== "scoring") return undefined;
    const id = setTimeout(() => setPhase("scored"), prefersReducedMotion() ? 0 : 700);
    return () => clearTimeout(id);
  }, [phase]);

  return (
    <div className={`${tile} flex flex-col lg:row-span-2`}>
      <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3 text-[13px]">
        <span className="min-w-0 truncate font-medium text-foreground">Frontend Engineer · Technical</span>
        <span className="shrink-0 font-mono tabular-nums text-muted-foreground">Q2 of 5</span>
      </div>
      <div className="flex flex-1 flex-col gap-5 p-5 sm:p-6">
        <p className="text-lg leading-snug font-medium text-foreground">
          How do you find and fix unnecessary re-renders in a large React application?
        </p>
        <p className="break-words rounded-[var(--radius-md)] border border-border bg-muted/40 p-4 text-[15px] leading-relaxed text-muted-foreground">
          I start with the React Profiler to see which components re-render and why, then check
          whether props change identity on every render and memoize where it pays off.
        </p>

        <div aria-live="polite" className="min-h-[11.5rem]">
          {phase === "idle" && (
            <p className="text-[13px] text-[var(--tertiary-foreground)]">
              Try it: score the sample answer above.
            </p>
          )}
          {phase === "scoring" && (
            <div role="status" className="space-y-3">
              <span className="sr-only">Scoring the sample answer…</span>
              {[0, 1, 2, 3].map((i) => (
                <div key={i} aria-hidden="true" className="skeleton h-3 rounded-full bg-[var(--surface-grouped)]" style={{ width: `${88 - i * 12}%` }} />
              ))}
            </div>
          )}
          {phase === "scored" && (
            <div className="reveal space-y-4">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[13px] font-medium text-muted-foreground">Sample evaluation</span>
                <span className="font-mono text-2xl font-medium tabular-nums text-foreground">
                  8.3<span className="text-base text-muted-foreground"> / 10</span>
                </span>
              </div>
              <ul className="space-y-3">
                {MEASURES.map((m, i) => (
                  <li key={m.label} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3 text-[13px]">
                      <span className="min-w-0 truncate text-foreground">{m.label}</span>
                      <span className="font-mono tabular-nums text-muted-foreground">{m.score}/10</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        className="bar-grow h-full rounded-full bg-[var(--ring)]"
                        style={{ width: `${m.score * 10}%`, animationDelay: `${i * 50}ms` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="mt-auto">
          <Button
            type="button"
            variant={phase === "scored" ? "outline" : "default"}
            size="sm"
            disabled={phase === "scoring"}
            onClick={() => setPhase(phase === "scored" ? "idle" : "scoring")}
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            {phase === "scored" ? "Reset sample" : phase === "scoring" ? "Scoring…" : "Score this answer"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function ResumeTile() {
  const [ref, seen] = useInView();
  return (
    <div ref={ref} className={tile}>
      <div className="flex items-center gap-3 border-b border-border px-5 py-3">
        <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 truncate font-mono text-[13px] text-foreground">resume.pdf</span>
        <span className="ml-auto shrink-0 text-[13px] text-muted-foreground">Read free</span>
      </div>
      <dl className="divide-y divide-border text-[15px]">
        {PARSED.map((row, i) => (
          <div
            key={row.label}
            className={`flex items-center justify-between gap-4 px-5 py-3 ${seen ? "parse-in" : "opacity-0"}`}
            style={{ animationDelay: `${i * 90}ms` }}
          >
            <dt className="shrink-0 text-muted-foreground">{row.label}</dt>
            <dd className="min-w-0 truncate text-right font-medium text-foreground">{row.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function CostTile() {
  return (
    <div className={`${tile} flex flex-col justify-between gap-6 p-5 sm:p-6`}>
      <p className="text-[13px] font-medium text-muted-foreground">Pay per session</p>
      <div className="space-y-1">
        <p className="font-mono text-3xl font-medium tabular-nums text-foreground">50 credits</p>
        <p className="text-[15px] text-muted-foreground">New accounts start with 100. No subscription.</p>
      </div>
    </div>
  );
}

export function Showcase() {
  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <div className="min-w-0 lg:col-span-7 lg:row-span-2 lg:grid">
        <ScoreTile />
      </div>
      <div className="min-w-0 lg:col-span-5">
        <ResumeTile />
      </div>
      <div className="min-w-0 lg:col-span-5">
        <CostTile />
      </div>
    </div>
  );
}
