# Design System Master File

> **LOGIC:** When building a specific page, first check `design-system/ai-mock-interview-system/pages/[page-name].md`.
> If that file exists, its rules **override** this Master file.
> If not, strictly follow the rules below.

---

**Project:** AI Mock Interview System
**Generated:** 2026-12-15
**Stack:** React 19 + Vite + Tailwind CSS v4 (`@tailwindcss/vite`) + shadcn/ui + `lucide-react` + `motion`
**Category:** AI Career Coaching & Interview SaaS

---

## Global Rules

### Color Palette (Semantic Tokens — `client/src/index.css`)

Use semantic Tailwind/shadcn tokens (`bg-background`, `text-foreground`, `bg-primary`, `border-border`) rather than hardcoded hex values.

| Role | Token | Light Value (`oklch`) | Approx. Hex | Usage |
|------|-------|-----------------------|-------------|-------|
| Background | `--background` | `oklch(1 0 0)` | `#FFFFFF` | Page canvas |
| Foreground | `--foreground` | `oklch(0.17 0.008 55)` | `#1F1D1B` | Primary body & heading text |
| Card | `--card` | `oklch(1 0 0)` | `#FFFFFF` | Elevated / bordered surfaces |
| Primary / CTA | `--primary` | `oklch(0.62 0.198 39)` | `#E8590C` | Primary actions, active states, links |
| Primary Foreground | `--primary-foreground` | `oklch(1 0 0)` | `#FFFFFF` | Text/icons on `--primary` |
| Secondary | `--secondary` | `oklch(0.968 0.004 55)` | `#F5F4F2` | Subtle surface fills, secondary buttons |
| Muted | `--muted` | `oklch(0.968 0.004 55)` | `#F5F4F2` | Disabled/subtle containers |
| Muted Foreground | `--muted-foreground` | `oklch(0.54 0.014 55)` | `#736E6A` | Secondary labels, captions (≥ 4.5:1 on white) |
| Accent | `--accent` | `oklch(0.955 0.028 60)` | `#FFF1E6` | Soft warm highlight / selected chip bg |
| Accent Foreground | `--accent-foreground` | `oklch(0.385 0.115 34)` | `#7C2D12` | Text on `--accent` |
| Destructive | `--destructive` | `oklch(0.55 0.24 27)` | `#DC2626` | Errors, end-session warnings |
| Border / Input | `--border` / `--input` | `oklch(0.92 0.005 55)` | `#E7E5E4` | Hairline 1px borders |
| Focus Ring | `--ring` | `oklch(0.765 0.15 47)` | `#FB923C` | `focus-visible` keyboard ring |

**Chart Scale (5-step warm amber-to-terracotta):**
`--chart-1` (`oklch(0.84 0.099 52)`), `--chart-2` (`oklch(0.765 0.15 47)`), `--chart-3` (`oklch(0.69 0.19 43)`), `--chart-4` (`oklch(0.62 0.198 39)`), `--chart-5` (`oklch(0.54 0.175 37)`).

---

### Typography

Already bundled via `@fontsource-variable/*` in `client/src/index.css` — do **not** add external Google Fonts `<link>` tags.

- **Heading Font (`--font-heading`):** `'Manrope Variable', 'Manrope', ui-sans-serif, system-ui, sans-serif`
- **Body Font (`--font-sans`):** `'Manrope Variable', 'Manrope', ui-sans-serif, system-ui, sans-serif`
- **Display / Accent:** `'Montserrat Variable', 'Montserrat'` (sparingly for hero/brand accents)
- **Monospace:** `'Geist Mono Variable', 'Geist Mono', ui-monospace, monospace` (timers, scores, code/technical prompts)
- **Mood:** Focused, warm-professional, modern SaaS, high-clarity

**Scale & Hierarchy:**
- Hero H1: `text-4xl sm:text-5xl font-bold tracking-tight text-foreground`
- Page H1: `text-2xl sm:text-3xl font-semibold tracking-tight text-foreground`
- Section H2: `text-lg sm:text-xl font-semibold text-foreground`
- Body: `text-sm sm:text-base leading-relaxed text-foreground`
- Muted / Meta: `text-xs sm:text-sm text-muted-foreground`

---

### Spacing, Radii & Motion

- **Base Radius (`--radius`):** `0.625rem` (`10px`)
  - Inputs & Buttons: `rounded-lg` (`8px`) or `rounded-[var(--radius)]`
  - Cards & Panels: `rounded-xl` (`12px`)
  - Modals & Drawers: `rounded-2xl` (`16px`)
- **Container Max-Width:** `max-w-6xl` or `max-w-7xl` consistently across navbar and page sections.
- **Motion Tokens (`client/src/index.css`):**
  - `--motion-quick: 150ms` (micro-interactions, hover color shifts)
  - `--motion-fast: 250ms` (tab/button state changes)
  - `--motion-enter: 180ms` (`cubic-bezier(0.22, 1, 0.36, 1)`)
  - `--motion-exit: 110ms` (`cubic-bezier(0.4, 0, 1, 1)`)
  - `--motion-panel: 300ms`
  - Always respect `@media (prefers-reduced-motion: reduce)`.

---

## Component Specs

### Buttons
- Always include `cursor-pointer` and `transition-colors duration-150`.
- Never use scale/translate hover effects that shift layout.
- **Primary:** `bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg px-5 py-2.5 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2`
- **Secondary:** `bg-secondary text-secondary-foreground hover:bg-secondary/80 border border-border rounded-lg px-5 py-2.5 font-medium`
- **Ghost / Outline:** `border border-border bg-transparent text-foreground hover:bg-accent hover:text-accent-foreground rounded-lg px-4 py-2`

### Cards
- Flat design with crisp `1px` hairline borders (`border border-border bg-card text-card-foreground rounded-xl p-6`).
- Interactive cards: `cursor-pointer transition-colors duration-200 hover:border-primary/40 hover:bg-accent/30` (no `translateY` shift).

### Forms & Inputs
- Every `<input>`, `<select>`, and `<textarea>` must have an associated `<label htmlFor="...">` (never rely on placeholder alone).
- Controlled React state (`value` + `onChange`) or `react-hook-form` + `zod`.
- Focus state: `border-input focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 focus-visible:outline-none`.

### Icons & Visuals
- Use `lucide-react` (primary) or `@phosphor-icons/react` consistently with `strokeWidth={1.75}` and fixed sizing (`w-4 h-4` inline, `w-5 h-5` buttons, `w-6 h-6` feature headers).
- **Never** use emoji characters as UI icons.

### Charts & Data Visualization (Report / Analytics)
- Use `chartConfig` / semantic `--chart-1`..`--chart-5` tokens.
- Limit radar/spider charts to 5–8 axes and pair with a readable numeric breakdown or table for accessibility.

---

## Style Guidelines

**Style:** Warm Flat SaaS (Crisp Hairline + High-Contrast Editorial)
**Keywords:** Minimalist, warm neutrals, hairline borders, typography-focused, zero clutter, accessible
**Page Pattern (Landing `/`):** Minimal & Direct + Demo — CTA above the fold, Hero > How It Works / Features > CTA.

---

## Anti-Patterns (Do NOT Use)

- ❌ **Emojis as UI icons** — Use `lucide-react` SVG icons.
- ❌ **Hardcoded Tailwind palette colors** (e.g. `bg-orange-500`, `text-slate-400`) — Use semantic CSS variable tokens (`bg-primary`, `text-muted-foreground`).
- ❌ **Layout-shifting hovers** — Avoid `hover:scale-105` or `hover:-translate-y-1` on cards/buttons.
- ❌ **Invisible focus states** — Never use `outline-none` without `focus-visible:ring-2 focus-visible:ring-ring`.
- ❌ **Unlabeled inputs** — Always pair inputs with `<label htmlFor>`.
- ❌ **Continuous decorative animations** — Reserve infinite animations strictly for active loading/recording indicators.

---

## Pre-Delivery Checklist

- [ ] No emojis used as icons (`lucide-react` SVGs only)
- [ ] `cursor-pointer` on all clickable elements
- [ ] Smooth `150ms–300ms` transitions without layout shift
- [ ] Contrast ≥ 4.5:1 for all body and muted text
- [ ] Visible `focus-visible` rings on all interactive controls
- [ ] `prefers-reduced-motion` respected
- [ ] Responsive at `375px`, `768px`, `1024px`, `1440px` with zero horizontal overflow
- [ ] No content obscured by fixed/sticky navigation
