import { cn } from '@/lib/utils'

/**
 * Page ground for full-screen pages (sign-in, errors, support). DESIGN.md is flat and
 * monochrome (near-black #08090A in dark, white in light), so this is a plain ground:
 * no glow, no grain. Put it first inside a `relative` container; content goes above it
 * with `relative z-10`. `fixed` pins it to the screen. `dim` is kept for callers.
 */
export function GrainBackground({ className, fixed = false }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'pointer-events-none inset-0 z-0 bg-background',
        fixed ? 'fixed' : 'absolute',
        className,
      )}
    />
  )
}
