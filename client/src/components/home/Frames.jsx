import { Cpu, FileText, Layers, Mic, UserCheck } from "lucide-react";
import { SiNodedotjs, SiPostgresql, SiReact, SiTypescript } from "react-icons/si";

// Product UI shown as live markup, not screenshots. These mirror the real screens
// (Step 1 resume profile, Step 2 voice interview, Step 3 report); they are decorative,
// so the whole frame is hidden from assistive tech and has no caption.

const frameClass =
  "w-full overflow-hidden rounded-[var(--radius-xl)] border border-border bg-card text-card-foreground shadow-[var(--shadow-md)] [contain:layout_style_paint]";

const WAVE = [4, 7, 12, 9, 16, 11, 20, 14, 8, 17, 12, 6, 10, 18, 13, 7, 15, 9, 5, 11, 7, 4];

const RUBRIC = [
  { label: "Technical accuracy", score: 9 },
  { label: "Relevance", score: 9 },
  { label: "Completeness", score: 8 },
  { label: "Communication", score: 8 },
  { label: "Confidence", score: 8 },
];

const SKILLS = [
  { label: "React", Icon: SiReact, color: "#61DAFB" },
  { label: "TypeScript", Icon: SiTypescript, color: "#3178C6" },
  { label: "Node.js", Icon: SiNodedotjs, color: "#5FA04E" },
  { label: "PostgreSQL", Icon: SiPostgresql, color: "#4169E1" },
];

export function VoiceFrame({ className = "", style }) {
  return (
    <div aria-hidden="true" style={style} className={`${frameClass} ${className}`}>
      <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3 text-[13px]">
        <span className="font-medium text-foreground">Frontend Engineer · Technical</span>
        <span className="flex items-center gap-2 font-mono tabular-nums text-muted-foreground">
          <span className="pulse-dot size-1.5 rounded-full bg-[var(--ring)]" />
          Question 2 of 5 · 01:30
        </span>
      </div>
      <div className="space-y-6 px-5 py-6 sm:px-6 sm:py-8">
        <p className="text-lg leading-snug font-medium text-foreground sm:text-xl">
          How do you find and fix unnecessary re-renders in a large React application?
        </p>
        <div className="space-y-2 text-[15px] leading-relaxed text-muted-foreground">
          <p className="text-[13px] font-medium text-[var(--tertiary-foreground)]">Live transcript</p>
          <p>
            I start with the React Profiler to see which components re-render and why, then check
            whether props change identity on every render&hellip;
          </p>
        </div>
      </div>
      <div className="flex items-center gap-4 border-t border-border px-5 py-4 sm:px-6">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <Mic className="size-4" />
        </span>
        <span className="wave flex h-8 flex-1 items-center justify-between text-[var(--ring)]">
          {WAVE.map((h, i) => (
            <i key={i} style={{ "--h": h, "--d": i }} />
          ))}
        </span>
      </div>
    </div>
  );
}

export function ResumeFrame({ className = "" }) {
  return (
    <div aria-hidden="true" className={`${frameClass} ${className}`}>
      <div className="flex items-center gap-3 border-b border-border px-5 py-3.5">
        <FileText className="size-4 text-muted-foreground" />
        <span className="font-mono text-[13px] text-foreground">resume.pdf</span>
        <span className="ml-auto text-[13px] text-muted-foreground">Read, no credits used</span>
      </div>
      <dl className="divide-y divide-border text-[15px]">
        <div className="flex items-center justify-between gap-4 px-5 py-4">
          <dt className="text-muted-foreground">Target role</dt>
          <dd className="font-medium text-foreground">Frontend Engineer</dd>
        </div>
        <div className="flex items-center justify-between gap-4 px-5 py-4">
          <dt className="text-muted-foreground">Experience</dt>
          <dd className="font-medium tabular-nums text-foreground">3 years</dd>
        </div>
        <div className="space-y-3 px-5 py-4">
          <dt className="text-muted-foreground">Skills found</dt>
          <dd className="flex flex-wrap gap-2">
            {SKILLS.map((skill) => {
              const Icon = skill.Icon;
              return (
                <span
                  key={skill.label}
                  className="inline-flex items-center gap-2 rounded-full border border-border bg-muted px-3 py-1.5 text-[13px] font-medium text-foreground"
                >
                  <Icon className="size-4" style={{ color: skill.color }} />
                  {skill.label}
                </span>
              );
            })}
          </dd>
        </div>
      </dl>
    </div>
  );
}

export function RubricFrame({ className = "" }) {
  return (
    <div aria-hidden="true" className={`${frameClass} ${className}`}>
      <div className="flex items-baseline justify-between gap-3 border-b border-border px-5 py-4">
        <span className="text-[13px] font-medium text-muted-foreground">Question 2 evaluation</span>
        <span className="font-mono text-2xl font-medium tabular-nums text-foreground">
          8.4<span className="text-base text-muted-foreground"> / 10</span>
        </span>
      </div>
      <ul className="space-y-5 px-5 py-6">
        {RUBRIC.map((metric) => (
          <li key={metric.label} className="space-y-2">
            <div className="flex items-center justify-between text-[15px]">
              <span className="text-foreground">{metric.label}</span>
              <span className="font-mono tabular-nums text-muted-foreground">{metric.score}/10</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-[var(--ring)]"
                style={{ width: `${metric.score * 10}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

const MODES = [
  { label: "Technical", hint: "Coding and fundamentals", Icon: Cpu, selected: true },
  { label: "Behavioral", hint: "STAR and leadership", Icon: UserCheck },
  { label: "System design", hint: "Architecture and scale", Icon: Layers },
];

export function ModeFrame({ className = "" }) {
  return (
    <div aria-hidden="true" className={`${frameClass} ${className}`}>
      <div className="border-b border-border px-5 py-3.5 text-[13px] font-medium text-muted-foreground">
        Interview mode
      </div>
      <div className="grid gap-3 p-5 sm:grid-cols-3">
        {MODES.map((mode) => {
          const Icon = mode.Icon;
          return (
            <div
              key={mode.label}
              className={`space-y-4 rounded-[var(--radius-md)] border p-4 ${
                mode.selected ? "border-foreground bg-muted" : "border-border"
              }`}
            >
              <Icon className="size-4 text-muted-foreground" />
              <div className="space-y-1">
                <p className="text-[15px] font-medium text-foreground">{mode.label}</p>
                <p className="text-[13px] text-muted-foreground">{mode.hint}</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function CreditsFrame({ className = "" }) {
  return (
    <div aria-hidden="true" className={`${frameClass} ${className}`}>
      <div className="border-b border-border px-5 py-3.5 text-[13px] font-medium text-muted-foreground">
        Session overview
      </div>
      <dl className="divide-y divide-border text-[15px]">
        <div className="flex items-center justify-between px-5 py-4">
          <dt className="text-muted-foreground">Session cost</dt>
          <dd className="font-mono font-medium tabular-nums text-foreground">50 credits</dd>
        </div>
        <div className="flex items-center justify-between px-5 py-4">
          <dt className="text-muted-foreground">Starting balance</dt>
          <dd className="font-mono font-medium tabular-nums text-foreground">100 credits</dd>
        </div>
      </dl>
    </div>
  );
}
