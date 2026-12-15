import { cva } from 'class-variance-authority';

import { cn } from '@/lib/utils'

/**
 * A pinging mark with a label: "Live" on a class that is running, "Open" on a room. The mark
 * is square, like the rest of the look; the ping stops under reduced motion and the mark stays.
 */
const liveDotVariants = cva('inline-flex items-center gap-2 text-[0.625rem] font-semibold tracking-widest uppercase select-none', {
  variants: {
    tone: {
      live: 'text-destructive',
      special: 'text-link',
      success: 'text-green-700 dark:text-green-400',
    },
  },
  defaultVariants: { tone: 'live' },
})

function LiveDot({
  className,
  tone,
  children,
  ...props
}) {
  return (
    <span data-slot="live-dot" className={cn(liveDotVariants({ tone }), className)} {...props}>
      <span className="relative flex size-2 items-center justify-center" aria-hidden="true">
        <span className="absolute size-full bg-current opacity-60 motion-safe:animate-ping" />
        <span className="relative size-1.5 bg-current" />
      </span>
      {children}
    </span>
  )
}

export { LiveDot, liveDotVariants }
