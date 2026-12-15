import { cn } from '@/lib/utils'

// Film grain: high-contrast grey SVG noise, tiled. Kept as a data URI so there's no image to load.
export const GRAIN = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='220'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3CfeComponentTransfer%3E%3CfeFuncR type='linear' slope='2.4' intercept='-0.7'/%3E%3CfeFuncG type='linear' slope='2.4' intercept='-0.7'/%3E%3CfeFuncB type='linear' slope='2.4' intercept='-0.7'/%3E%3C/feComponentTransfer%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`

/**
 * A backdrop with soft, unsaturated orange glows and film grain, for full-screen pages
 * (support, errors, sign-in). Put it first inside a `relative` container; content goes above
 * it with `relative z-10` in `text-foreground`. Light mode is a warm off-white with the glows
 * darker than the page; dark mode is near-black with them lighter. `dim` tones the glows down
 * for pages with a lot of text, so it reads well straight on the background.
 *
 * `fixed` pins it to the screen, for a full page: however long the page, the glows stay where
 * they are and only the content scrolls over them. Without it, it fills its container (a
 * demo box, the loading panel inside the app).
 */
export function GrainBackground({
  className,
  dim = false,
  fixed = false
}) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'pointer-events-none inset-0 z-0 overflow-hidden bg-[#f6f1ec] dark:bg-[#0b0a09]',
        fixed ? 'fixed' : 'absolute',
        className,
      )}
    >
      <div className={cn('absolute inset-0', dim && 'opacity-45')}>
        {/* A faint glow at the top right corner. */}
        <div className="absolute -top-[25%] -right-[15%] h-[55%] w-[55%] rounded-full bg-[radial-gradient(closest-side,rgb(214_138_90/0.6),transparent)] blur-3xl dark:bg-[radial-gradient(closest-side,rgb(168_118_84/0.5),transparent)]" />
        {/* The main glow rising from the bottom: muted orange around a pale cream centre. It
          stays in the lower part, so the middle of the page is dark and the text reads well. */}
        <div className="absolute -bottom-[38%] left-1/2 h-[80%] w-[130%] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgb(204_114_64/0.95)_0%,rgb(220_146_96/0.9)_30%,rgb(232_176_132/0.75)_52%,rgb(240_204_176/0.5)_72%,rgb(244_222_204/0.2)_88%,transparent)] blur-2xl dark:bg-[radial-gradient(closest-side,rgb(236_226_212/0.95)_0%,rgb(214_170_132/0.85)_35%,rgb(150_100_70/0.45)_65%,transparent)]" />
      </div>
      {/* Grain in two layers: overlay makes it crisp on the glow, and a light plain layer
          adds it to the black without turning the black grey. */}
      <div
        className="absolute inset-0 opacity-45 mix-blend-overlay"
        style={{ backgroundImage: GRAIN }}
      />
      <div
        className="absolute inset-0 opacity-[0.06]"
        style={{ backgroundImage: GRAIN }}
      />
    </div>
  )
}
