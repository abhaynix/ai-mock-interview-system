# Page Override: Interview Flow (`/interview`)

> Overrides `MASTER.md` for `InterviewPage.jsx`, `Step1SetUp.jsx`, `Step2Interview.jsx`, and `Step3Report.jsx`.

---

## Layout & Focus Mode

- **Single-Column Focus:** Keep setup (`Step1SetUp`) and active interview (`Step2Interview`) centered in `max-w-3xl` to minimize visual distractions.
- **Report View (`Step3Report`):** Expand to `max-w-5xl` for multi-column score summary + question-by-question feedback cards.
- **Step Indicator:** Show clear 3-step progress (`1. Setup` → `2. Interview` → `3. Report`) with `aria-current="step"` on the active step.

## Step 1: Setup (`Step1SetUp`)

- **Mode Selector:** Use accessible radio/button group cards (`HR`, `Technical`, `System Design`, `Behavioral`) with `aria-pressed` / `role="radiogroup"` and clear selected border (`border-primary bg-accent/50`).
- **Resume Upload:** Dropzone with keyboard-accessible file trigger, clear file-name/size feedback, and non-blocking loading skeleton/spinner while `POST /api/interview/resume` runs.

## Step 2: Live Interview (`Step2Interview`)

- **Timer & Recording State:** Use `font-mono` (`Geist Mono`) with `tabular-nums` for countdown/elapsed timers so numbers never jitter.
- **Audio/Mic Controls:** Explicit visual state for idle, listening/recording (pulse indicator only while active, respecting `prefers-reduced-motion`), and submitting.
- **No Unintended Navigation:** Confirm before leaving an in-progress interview.

## Step 3: Report (`Step3Report`)

- **Score Visualization:** Pair circular/radar score indicators (`--chart-1`..`--chart-5`) with explicit numeric labels (e.g., `82 / 100`) — never rely on color alone.
- **PDF Export:** Primary/secondary action button with loading state while `jspdf` generates the report.
