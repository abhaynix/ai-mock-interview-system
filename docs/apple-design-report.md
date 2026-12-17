# Apple-Grade Design Audit & Redesign Blueprint

**Target Codebase:** `client/` (React 19, Vite, Tailwind CSS v4, `@ui-sdk/react` / `@base-ui/react`, `motion` v12, `sonner`)  
**Design Standard:** Apple Human Interface Guidelines & *Designing Fluid Interfaces* (WWDC 2018 / 2020 / 2026) translated for the web.

---

## 1. Current UI Diagnosis

The current interface is built on a sharp-cornered, utilitarian "Masterji" aesthetic (`rounded-none`, uppercase tracked labels, underline-only inputs, flat `1px` borders, and CSS transition timing). While functional and consistent, it reads as rigid and mechanical rather than fluid, tactile, and calm.

### Cross-Cutting System Issues

1. **Geometry & Corner Continuity:** Nearly every container and control (`Button`, `Card`, `DialogContent`, `DropdownMenuContent`, `Badge`, `Toaster`, `PageHeader`, `StateBlocks`) forces `rounded-none`. Sharp 90° corners create visual friction and prevent nested elements from feeling like cohesive, physical layers.
2. **Typography & Tracking:**
   - **Overuse of all-caps + wide tracking:** `Button`, `CardTitle`, `DialogTitle`, `TabsTrigger`, `Badge`, `DropdownMenuItem`, `NavBar` links, and `Timer` labels all use `uppercase` with `tracking-wider` or `tracking-widest`. This flattens hierarchy and reduces scannability.
   - **Font mixing without optical discipline:** `index.css` loads `Manrope Variable`, `Montserrat Variable`, `Geist Variable`, and `Geist Mono Variable`, mixing `font-sans` (Manrope), `font-montserrat`, and `font-mono` for UI numbers. Display headings lack size-specific negative tracking, and KPI numbers (`Dashboard.jsx`, `Step3Report.jsx`, `Timer.jsx`) use `font-mono` instead of proportional `tabular-nums`.
3. **Depth, Materials & Accessibility:**
   - Surfaces (`--card`, `--popover`) are opaque solids with `ring-1 ring-foreground/5` or `border-border`. `NavBar.jsx` uses `bg-background/95 backdrop-blur-xs`, which is too opaque to convey floating translucency.
   - `index.css` handles `@media (prefers-reduced-motion: reduce)` for CSS variables, but lacks `@media (prefers-reduced-transparency: reduce)` and `@media (prefers-contrast: more)` fallbacks.
4. **Motion & Interruptibility:**
   - `motion` (`12.38.0`) is installed in `client/package.json` but unused in core UI primitives.
   - `TabsIndicator` (`tabs.jsx`) animates layout properties (`transition-[top,left,width,height] duration-250 ease-out`) instead of GPU-composited `transform`.
   - `Button` (`button.jsx`) uses `transition-all` and only shifts `active:not-aria-[haspopup]:translate-y-px` rather than an immediate pointer-down scale (`0.97`).
   - `DialogContent` (`dialog.jsx`) and `UserDetailDrawer.jsx` rely on fixed-duration CSS transitions (`300ms cubic-bezier(0.22, 1, 0.36, 1)`) that cannot be interrupted, redirected, or dismissed via swipe/drag gestures.
   - `Skeleton` (`skeleton.jsx`) is a static `bg-muted` block with no shimmer or rounded geometry.

### Per-Screen Diagnosis

| Screen | Key Files | Concrete Issues Observed |
| :--- | :--- | :--- |
| **Landing** | `pages/Home.jsx` | Hero `h1` (`sm:text-5xl`) lacks negative optical tracking; `Card` product preview uses flat `border-border` with no layered elevation; `showProfilePrompt` banner sits as a sharp-edged box above the hero; `space-y-20` with hard `<Separator />` dividers feels boxy. |
| **Login / Auth** | `pages/Auth.jsx`, `components/AuthModel.jsx` | `AuthModel` wraps `Auth` in a `rounded-none` `DialogContent` with `sr-only` title; standalone `/auth` uses `GrainBackground`, but the auth card and Google sign-in button lack tactile press feedback and translucent material separation. |
| **Dashboard** | `pages/Dashboard.jsx` | `PageHeader` is a heavy bordered box (`border border-border bg-card p-6 sm:p-8`); 3 metric cards use uppercase `CardTitle` (`text-lg`) with `font-mono text-3xl` numbers, inverting label-to-value hierarchy; recent interviews list lacks subtle hover depth and status clarity. |
| **Mock Interview Room** | `pages/InterviewPage.jsx`, `components/Step2Interview.jsx`, `components/Timer.jsx` | `InterviewPage` top progress bar is an opaque `border-b bg-card` strip with uppercase steps; `Step2Interview` places the AI `<video>` in a harsh `border border-border bg-black` rectangle; `Timer` uses `font-mono text-2xl` with an uppercase label and a thin `h-1.5` bar; answer `Textarea` and controls sit in flat stacked boxes without sticky/floating action ergonomics. |
| **Feedback / Results** | `components/Step3Report.jsx`, `pages/ReportPage.jsx`, `pages/InterviewHistory.jsx` | `MetricCard` repeats the `CardTitle` uppercase + `font-mono text-2xl` pattern; filter `Tabs` use sharp box indicators; expandable question accordion rows lack smooth height/opacity transitions; `InterviewHistory` list rows lack grouped inset styling. |
| **Resume Upload & Review** | `components/Step1SetUp.jsx` | Mode selector cards (`Technical`, `Behavioral`, `System Design`) use sharp borders; resume upload opens a `Dialog` with a `rounded-none` dropzone; underline `Input` fields (`border-b-input px-0`) feel sparse inside wide cards and lack clear focus containers. |
| **Pricing / Payments** | `components/BuyCreditsModal.jsx` | No dedicated `/pricing` route exists; credit packs live inside `BuyCreditsModal` (`Dialog`). Pack cards are flat `rounded-none` boxes with `font-mono` prices and hardcoded Razorpay theme `#ea580c`; no visual highlight on the recommended pack or smooth selection state. |
| **Profile & Settings** | `pages/Profile.jsx`, `pages/AccountSettings.jsx`, `pages/Referrals.jsx` | `Profile` mixes avatar, completeness `Progress`, underline `Input`s, `Textarea`, and skill `Badge`s inside flat bordered cards; `AccountSettings` referral link box uses underline input + copy button without grouped row alignment. |
| **Admin** | `pages/AdminDashboard.jsx`, `components/admin/UserDetailDrawer.jsx`, `InterviewTrendChart.jsx` | Dense tables and audit logs sit in sharp bordered containers; `UserDetailDrawer` is a static slide-over panel without backdrop blur, spring physics, or drag-to-dismiss; search `Input` is underline-only. |
| **404 / Error States** | `pages/NotFound.jsx`, `pages/ErrorPage.jsx`, `components/ErrorBoundary.jsx`, `StateBlocks.jsx` | `ErrorPage` renders over `GrainBackground` with `rounded-none` buttons; `StateBlocks` (`LoadingState`, `ErrorState`, `EmptyState`) are sharp-cornered `border-border bg-card` rectangles that feel abrupt during route transitions. |

---

## 2. Target Apple-Grade Design System

Adopt a unified token architecture in `client/src/index.css` using `@theme inline` and CSS custom properties for both Light and Dark appearances.

### Color Palette (OKLCH)

Preserve PrepVisor's warm editorial character while shifting surfaces, borders, and accents toward Apple's layered neutral + vibrant accent model.

| Token | Light Mode (`:root`) | Dark Mode (`.dark`) | Usage |
| :--- | :--- | :--- | :--- |
| `--background` | `oklch(0.985 0.002 60)` | `oklch(0.11 0.004 60)` | Base canvas (warm off-white / near-black) |
| `--surface-elevated` | `oklch(1 0 0)` | `oklch(0.165 0.004 60)` | Cards, grouped containers |
| `--surface-grouped` | `oklch(0.962 0.003 60)` | `oklch(0.21 0.004 60)` | Inset form rows, secondary wells |
| `--surface-glass` | `oklch(1 0 0 / 72%)` | `oklch(0.18 0.004 60 / 72%)` | Sticky NavBar, floating toolbars, sheets |
| `--surface-scrim` | `oklch(0 0 0 / 24%)` | `oklch(0 0 0 / 52%)` | Modal/drawer backdrop |
| `--border` | `oklch(0 0 0 / 8%)` | `oklch(1 0 0 / 10%)` | Subtle hairline separators |
| `--border-specular` | `oklch(1 0 0 / 60%)` | `oklch(1 0 0 / 14%)` | Top-edge glass highlight |
| `--foreground` | `oklch(0.16 0.006 55)` | `oklch(0.97 0.002 60)` | Primary text |
| `--muted-foreground` | `oklch(0.48 0.01 55)` | `oklch(0.68 0.006 60)` | Secondary labels, descriptions |
| `--tertiary-foreground` | `oklch(0.62 0.008 55)` | `oklch(0.50 0.005 60)` | Placeholders, timestamps, metadata |
| `--primary` | `oklch(0.60 0.195 38)` | `oklch(0.66 0.19 40)` | Primary CTA, active rings, key highlights |
| `--destructive` | `oklch(0.56 0.22 25)` | `oklch(0.68 0.18 24)` | Errors, timer critical (`<= 5s`), delete |
| `--success` | `oklch(0.56 0.16 148)` | `oklch(0.68 0.15 148)` | Passing scores, completion, live status |

### Typography Scale

Switch default `--font-sans` and `--font-heading` to the platform system UI stack (`-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", system-ui, sans-serif`) with `font-optical-sizing: auto`. Reserve `Geist Mono` only for code/tokens; use proportional `font-sans` with `font-variant-numeric: tabular-nums` for timers, scores, credit balances, and prices.

| Role | Size | Weight | Line Height | Letter Spacing (Tracking) | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Display Hero** | `clamp(2.25rem, 4.5vw, 3.5rem)` | `600` | `1.08` | `-0.028em` | `text-balance`, no uppercase |
| **Page Title (`h1`)** | `1.75rem` – `2rem` | `600` | `1.15` | `-0.022em` | Replaces `PageHeader` Montserrat |
| **Section Title (`h2`)** | `1.25rem` – `1.5rem` | `600` | `1.22` | `-0.016em` | Sentence case |
| **Card Title (`h3`)** | `1.0625rem` (`17px`) | `600` | `1.3` | `-0.01em` | Drop `uppercase tracking-wider` |
| **Body** | `0.9375rem` – `1rem` | `400` | `1.5` | `0em` | Default reading copy |
| **Callout / Label** | `0.8125rem` (`13px`) | `500` | `1.38` | `-0.005em` | Form labels, nav items, buttons |
| **Caption / Micro** | `0.75rem` (`12px`) | `500` | `1.33` | `+0.01em` | Metadata, badges, helper text |
| **Numeric KPI / Timer** | `1.5rem` – `2.25rem` | `600` | `1.1` | `-0.02em` | `tabular-nums` (`font-variant-numeric`) |

### Spacing Grid & Touch Targets

- **Base unit:** `4px` (`0.25rem`). Standard rhythm: `4, 8, 12, 16, 20, 24, 32, 48, 64px`.
- **Page container:** `max-w-6xl` (`1152px`) for wide workspaces (Home, Interview Room, Admin); `max-w-5xl` (`1024px`) for focused views (Dashboard, History, Report, Profile).
- **Touch targets:** Minimum `44px` (`min-h-11`) on primary interactive controls on touch viewports; `36px`–`40px` (`h-9` / `h-10`) on desktop dense toolbars.

### Border Radii (Concentric Nesting)

Enforce concentric nesting (`outerRadius = innerRadius + padding`) across all surfaces:

- `--radius-xs`: `6px` (badges, inline code, small chips)
- `--radius-sm`: `10px` (buttons, inputs, dropdown items, segmented tab thumbs)
- `--radius-md`: `14px` (cards, alerts, toasts, video frame)
- `--radius-lg`: `20px` (dialogs, modals, hero preview card)
- `--radius-xl`: `24px` (bottom/side sheets)
- `--radius-pill`: `9999px` (pills, avatars, live dots, progress tracks)

### Layered Shadows & Translucent Materials

Replace flat `shadow-sm` + `1px` opaque borders with ambient + contact shadow pairs and glass chrome:

```css
--shadow-sm: 0 1px 2px oklch(0 0 0 / 4%), 0 1px 3px oklch(0 0 0 / 6%);
--shadow-md: 0 4px 12px oklch(0 0 0 / 6%), 0 1px 3px oklch(0 0 0 / 5%);
--shadow-lg: 0 12px 32px oklch(0 0 0 / 10%), 0 2px 6px oklch(0 0 0 / 6%);
--shadow-sheet: 0 24px 64px oklch(0 0 0 / 18%), 0 4px 16px oklch(0 0 0 / 8%);

.glass-surface {
  background: var(--surface-glass);
  backdrop-filter: blur(20px) saturate(180%);
  -webkit-backdrop-filter: blur(20px) saturate(180%);
  border: 1px solid var(--border);
  box-shadow: inset 0 1px 0 var(--border-specular);
}

@media (prefers-reduced-transparency: reduce) {
  .glass-surface {
    background: var(--surface-elevated);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
}

@media (prefers-contrast: more) {
  :root, .dark {
    --border: currentColor;
  }
}
```

### Motion & Easing Curves

Use `motion` (`motion/react`) for interruptible, velocity-aware springs, and restrict CSS transitions to `transform` and `opacity`:

- **Default UI Spring (critically damped, zero overshoot):**  
  `{ type: "spring", bounce: 0, duration: 0.35 }` (maps to Apple `damping: 1.0, response: 0.35`). Used for modals, tabs, accordions, popovers.
- **Momentum / Gesture Spring (sheets, drawers, flick-to-dismiss):**  
  `{ type: "spring", bounce: 0.2, duration: 0.35 }` (maps to Apple `damping: 0.8, response: 0.35`), passing release velocity from Pointer Events.
- **Pointer-Down Press Feedback:**  
  Instant `transform: scale(0.97)` on `:active` / `onPointerDown` (`100ms ease-out`), never waiting for `click`.
- **Reduced Motion (`prefers-reduced-motion: reduce`):**  
  Replace all springs, slides, and scales with a `180ms` opacity cross-fade (`transform: none !important`).

---

## 3. Component Blueprint

| Component | Current State (`client/src/`) | Apple-Grade Upgrade |
| :--- | :--- | :--- |
| **Buttons** (`ui/button.jsx`) | `rounded-none`, `uppercase tracking-widest text-xs`, `transition-all`, `active:translate-y-px`. | `rounded-[var(--radius-sm)]`, sentence-case `text-[13px] font-medium tracking-normal`, `transition-[transform,background-color,opacity] duration-100 ease-out`, `active:scale-[0.97]`. Keep `data-variant` for `lib/sound.ts`. |
| **Inputs & Textareas** (`ui/input.jsx`, `ui/textarea.jsx`) | Underline-only (`border-b-input px-0 bg-transparent rounded-none`). | Filled inset well (`bg-[var(--surface-grouped)] rounded-[var(--radius-sm)] px-3.5 py-2 border border-transparent`) with a crisp `focus-visible:border-primary focus-visible:bg-background focus-visible:ring-3 focus-visible:ring-primary/15`. Keep the `Textarea` uncontrolled-value optimization in `textarea.jsx`. |
| **Cards** (`ui/card.jsx`) | `rounded-none`, `ring-1 ring-foreground/5`, `CardTitle` is `uppercase tracking-wider`. | `rounded-[var(--radius-md)]`, `bg-[var(--surface-elevated)]`, `border border-[var(--border)]`, `shadow-[var(--shadow-sm)]`. `CardTitle` in sentence case (`text-[17px] font-semibold tracking-[-0.01em]`). |
| **Modals / Dialogs** (`ui/dialog.jsx`, `alert-dialog.jsx`, `UserDetailDrawer.jsx`) | `rounded-none`, CSS `300ms` scale/opacity, no swipe-to-dismiss on drawers. | `rounded-[var(--radius-lg)]`, `glass-surface` or elevated popover with `shadow-[var(--shadow-lg)]`, `motion` spring enter/exit (`bounce: 0, duration: 0.35`). Add pointer-drag dismiss with velocity projection on `UserDetailDrawer` (`rounded-l-[var(--radius-xl)]`). |
| **Tabs** (`ui/tabs.jsx`) | `uppercase tracking-wider`, `TabsIndicator` animates `top, left, width, height`. | Apple-style segmented control for `default` variant: `bg-[var(--surface-grouped)] p-1 rounded-[var(--radius-sm)]`, active pill (`bg-[var(--surface-elevated)] shadow-[var(--shadow-sm)] rounded-[calc(var(--radius-sm)-4px)]`) animated via `motion` `layoutId` spring (`transform`-composited, interruptible). |
| **Badges & Chips** (`ui/badge.jsx`, `ui/chip.jsx`) | `rounded-none`, `text-[0.625rem] uppercase tracking-widest`. | `rounded-full` (pill) or `rounded-[var(--radius-xs)]`, sentence-case `text-xs font-medium tracking-normal px-2.5 py-0.5`, soft tinted fills (`bg-primary/10 text-primary`, `bg-[var(--surface-grouped)] text-muted-foreground`). |
| **Toasts** (`App.jsx` `Toaster`) | `rounded-none border border-border bg-card shadow-sm`. | Floating pill/card (`rounded-[var(--radius-md)] glass-surface shadow-[var(--shadow-md)]`), `tabular-nums`, semantic icon alignment. |
| **Dropdowns & Popovers** (`ui/dropdown-menu.jsx`, `popover.jsx`) | `rounded-none`, opaque `bg-popover`, `uppercase tracking-wider` items. | `rounded-[var(--radius-md)] glass-surface shadow-[var(--shadow-lg)] p-1.5`, sentence-case `text-[13px]` items with `rounded-[var(--radius-xs)]` highlight and `origin-(--transform-origin)` spring materialize. |
| **Skeletons** (`ui/skeleton.jsx`, `StateBlocks.jsx`) | Static `bg-muted` rectangle, `rounded-none`. | `rounded-[var(--radius-sm)] bg-[var(--surface-grouped)]` with subtle compositor-only opacity pulse (`prefers-reduced-motion` safe). Round `LoadingState`, `ErrorState`, and `EmptyState` containers to `--radius-md`. |
| **Navigation** (`NavBar.jsx`, `Footer.jsx`, `PageHeader.jsx`) | `NavBar` is `bg-background/95` with `uppercase tracking-widest` links; `PageHeader` is a bordered box. | `NavBar`: true translucent `glass-surface` (`h-14`–`h-16`) with bottom scroll-edge hairline, sentence-case nav links with sliding pill/underline indicator, and `rounded-[var(--radius-sm)]` brand mark. `PageHeader`: borderless editorial header with `h1` (`-0.022em` tracking) and clean spacing instead of a heavy outer box. |

---

## 4. Page-by-Page Redesign Plan

### 1. Landing (`pages/Home.jsx`)
- **Visual & Hierarchy:** Remove the boxed `showProfilePrompt` border heaviness—render it as a sleek, dismissible tinted banner (`rounded-[var(--radius-md)]`). Set the hero `h1` with `-0.028em` tracking and `leading-[1.08]`.
- **Product Preview Card:** Upgrade the right-hand sample rubric card to `rounded-[var(--radius-lg)]` with `shadow-[var(--shadow-md)]`, subtle top specular border, and `tabular-nums` on the `8.4 / 10` score and `1:30` timer.
- **Sections:** Replace hard `<Separator />` lines between Workflow, Modes, and Capabilities with generous vertical rhythm (`space-y-24`) and subtle surface contrast.

### 2. Login / Auth (`pages/Auth.jsx`, `components/AuthModel.jsx`)
- **Auth Card:** Center a clean `rounded-[var(--radius-lg)]` elevated glass card (`max-w-md`) over `GrainBackground`.
- **Action Ergonomics:** Give the Google Sign-In button `min-h-11`, `rounded-[var(--radius-sm)]`, and `active:scale-[0.97]` immediate press feedback. Surface referral bonus badges as soft tinted pills (`rounded-full`).

### 3. Dashboard (`pages/Dashboard.jsx`)
- **Header & KPIs:** Convert `PageHeader` to a borderless editorial header. In the 3-column metric grid, flip the hierarchy: small muted sentence-case label (`text-[13px] text-muted-foreground`) above a large proportional `tabular-nums` figure (`text-3xl font-semibold tracking-[-0.02em]`).
- **Recent Sessions:** Style interview rows as an Apple grouped list (`rounded-[var(--radius-md)]`, `divide-y divide-[var(--border)]`) with subtle hover fill and `tabular-nums` dates/scores.

### 4. Mock Interview Room (`pages/InterviewPage.jsx`, `Step2Interview.jsx`, `Timer.jsx`)
- **Top Stepper (`InterviewPage.jsx`):** Replace the opaque uppercase bar with a compact translucent step bar (`glass-surface`) showing numbered pill steps (`1 Setup`, `2 Interview`, `3 Report`).
- **Stage Layout (`Step2Interview.jsx`):** Round the AI interviewer `<video>` frame to `rounded-[var(--radius-lg)]` with `shadow-[var(--shadow-md)]` and an overlaid translucent mute/voice-gender pill control.
- **Timer (`Timer.jsx`):** Display remaining time in `tabular-nums` `font-sans` (`text-2xl font-semibold`) with smooth color transition (`foreground` → `primary` `< 15s` → `destructive` `<= 5s`) and rounded `h-2` progress track.
- **Answer Workspace:** Group the `Textarea`, mic/recording `LiveDot` indicator, and Submit/Skip controls into a unified elevated card (`rounded-[var(--radius-md)]`) with keyboard shortcut hints (`⌘ + Enter`).

### 5. Feedback / Results (`Step3Report.jsx`, `ReportPage.jsx`, `InterviewHistory.jsx`)
- **Score Summary:** Feature a clear hero score ring/card with `tabular-nums` percentage and 5-metric breakdown bars (`rounded-full`).
- **Question Accordion:** Replace instant show/hide on `expandedIndex` with a `motion` height/opacity transition (`bounce: 0, duration: 0.3`) and segmented filter tabs (`All`, `Answered`, `Skipped`).
- **History (`InterviewHistory.jsx`):** Use grouped list rows with status pills (`Completed`, `Incomplete`), `tabular-nums` scores, and single-click PDF export actions.

### 6. Resume Upload & Review (`components/Step1SetUp.jsx`)
- **Mode Selector:** Upgrade `Technical`, `Behavioral`, and `System Design` cards to `rounded-[var(--radius-md)]` tactile tiles with `active:scale-[0.98]` and a crisp `primary` ring + tinted background when selected.
- **Upload Modal & Dropzone:** Style the PDF dropzone inside the `Dialog` with `rounded-[var(--radius-md)]`, dashed hairline border, and smooth drag-over scale/tint feedback (`isDragging`).
- **Form Fields:** Replace underline `Input`s for Role, Experience, and Skills with filled inset inputs (`bg-[var(--surface-grouped)]`) and clear inline validation messages.

### 7. Pricing / Payments (`components/BuyCreditsModal.jsx`, `pages/RefundPolicy.jsx`)
- **Credit Pack Cards:** Since pricing lives inside `BuyCreditsModal`, upgrade the pack cards to `rounded-[var(--radius-md)]` interactive tiles with `tabular-nums` pricing, clear per-credit value subtext, and a tinted "Best Value" pill on the featured pack.
- **Checkout Flow:** Keep Razorpay modal handoff responsive with immediate loading state on the selected pack button and clear `Alert` feedback if payments are unconfigured.

### 8. Profile & Settings (`pages/Profile.jsx`, `pages/AccountSettings.jsx`, `pages/Referrals.jsx`)
- **Profile (`Profile.jsx`):** Use an Apple Settings-style grouped layout: top identity/completeness summary card (`Avatar` + `Progress` pill), followed by grouped inset fields for Target Role, Experience, Skills (removable `rounded-full` chips), Projects, and Summary.
- **Account Settings & Referrals (`AccountSettings.jsx`, `Referrals.jsx`):** Present the referral URL in a grouped copy-row (`rounded-[var(--radius-sm)]` inset well + inline Copy button with animated check icon swap).

### 9. Admin (`pages/AdminDashboard.jsx`, `UserDetailDrawer.jsx`, `InterviewTrendChart.jsx`)
- **Admin Workspace:** Adopt segmented `Tabs` (`Overview`, `Users`, `Audit Logs`), rounded search well (`rounded-[var(--radius-sm)]`), and `tabular-nums` across all user counts, credits, and timestamps.
- **User Detail Drawer (`UserDetailDrawer.jsx`):** Upgrade from a static panel to a `glass-surface` / elevated right sheet (`rounded-l-[var(--radius-xl)]`, `shadow-[var(--shadow-sheet)]`) with `motion` spring slide-in and pointer-drag-to-dismiss.

### 10. 404 / Error States (`pages/NotFound.jsx`, `pages/ErrorPage.jsx`, `ErrorBoundary.jsx`, `StateBlocks.jsx`)
- **Error Pages (`ErrorPage.jsx`):** Center a calm, elevated `rounded-[var(--radius-lg)]` card over `GrainBackground` with a `rounded-[var(--radius-md)]` icon badge, concise recovery copy, and `min-h-11` primary/secondary actions (`Go to Home`, `Try again`).
- **Inline State Blocks (`StateBlocks.jsx`):** Round `LoadingState`, `ErrorState`, and `EmptyState` to `rounded-[var(--radius-md)]` with softer hairline borders and balanced padding.

---

## 5. Implementation Summary (Before / After)

Implemented on branch `feat/apple-design-redesign` across 3 sequential batches, each verified with `cd client && npm run build` (0 errors).

| Area | Before | After |
| :--- | :--- | :--- |
| **Tokens & Accessibility** (`index.css`) | Square `0.625rem` base radius, opaque `bg-card`, no reduced-transparency or high-contrast fallbacks. | Layered OKLCH surfaces (`--surface-elevated`, `--surface-grouped`, `--surface-glass`, `--surface-scrim`), concentric radii (`--radius-xs` to `--radius-xl`), ambient+contact shadows, `.glass-surface`, and `prefers-reduced-motion` / `prefers-reduced-transparency` / `prefers-contrast` rules. |
| **Typography** (`index.css`, all views) | Mixed `Manrope`, `Montserrat`, and `Geist Mono` for KPIs; widespread `uppercase tracking-widest`. | System UI stack (`SF Pro` / `system-ui`) with `font-optical-sizing: auto`, negative tracking on headings (`-0.015em` to `-0.028em`), sentence-case labels, and proportional `tabular-nums` on timers, scores, credit counts, and prices. |
| **Primitives** (`components/ui/*`, `App.jsx`) | `rounded-none` buttons, inputs, cards, dialogs, dropdowns, badges, and toasts; `TabsIndicator` animated layout properties (`top`, `left`, `width`, `height`). | Concentric rounded geometry, inset grouped `Input` / `Textarea`, tactile `active:scale-[0.97]` buttons, `glass-surface` floating chrome (NavBar, Popover, DropdownMenu, Dialog, AlertDialog, Toaster), `transform`/`opacity`-only `TabsIndicator`, animated `Skeleton`. |
| **Core Funnel** (`Home`, `Auth`, `Dashboard`, `Step1SetUp`, `InterviewPage`, `Step2Interview`, `Timer`, `Step3Report`, `InterviewHistory`) | Sharp boxes, inverted KPI label/value hierarchy, `font-mono` timers/scores. | Editorial `PageHeader`, `tabular-nums` KPIs and `Timer`, rounded video stage & profile banners, translucent stepper bar, preserved API/CSRF/Firebase/payment logic. |
| **Secondary & Admin** (`BuyCreditsModal`, `UserDetailDrawer`, `ErrorPage`, `StateBlocks`) | Flat `ring-1` credit cards, sharp static drawer, `rounded-none` error/state blocks. | Elevated rounded credit pack cards with `tabular-nums` pricing, `glass-surface` `UserDetailDrawer` with `--radius-xl` sheet edge, rounded `ErrorPage` and `StateBlocks`. |
