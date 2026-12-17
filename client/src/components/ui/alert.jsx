import { cva } from 'class-variance-authority';

import { cn } from '@/lib/utils'

// A note on the page: flat and square, a line down its left edge in the colour of its kind.
const alertVariants = cva(
  "relative grid w-full gap-1 rounded-[var(--radius-md)] border border-border bg-[var(--surface-grouped)] px-4 py-3.5 text-sm has-[>svg]:grid-cols-[auto_1fr] has-[>svg]:gap-x-3 [&>svg]:row-span-2 [&>svg]:mt-0.5 [&>svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: 'border-border [&>svg]:text-muted-foreground',
        info: 'border-primary/30 bg-primary/5 [&>svg]:text-primary',
        success: 'border-green-600/30 bg-green-600/5 dark:border-green-400/30 [&>svg]:text-green-700 dark:[&>svg]:text-green-400',
        destructive: 'border-destructive/30 bg-destructive/8 [&>svg]:text-destructive',
      },
    },
    defaultVariants: { variant: 'default' },
  },
)

function Alert({
  className,
  variant,
  ...props
}) {
  // Something that went wrong is announced at once; the rest wait their turn.
  return <div data-slot="alert" role={variant === 'destructive' ? 'alert' : 'status'} className={cn(alertVariants({ variant }), className)} {...props} />
}

function AlertTitle({
  className,
  ...props
}) {
  return <div data-slot="alert-title" className={cn('text-sm font-semibold tracking-[-0.005em] text-foreground', className)} {...props} />
}

function AlertDescription({
  className,
  ...props
}) {
  return <div data-slot="alert-description" className={cn('leading-relaxed text-muted-foreground', className)} {...props} />
}

export { Alert, AlertDescription, AlertTitle, alertVariants }
