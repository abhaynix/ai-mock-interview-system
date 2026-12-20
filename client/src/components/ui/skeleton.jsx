import { cn } from '@/lib/utils'

function Skeleton({
  className,
  ...props
}) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn('skeleton rounded-[var(--radius-sm)] bg-[var(--surface-grouped)]', className)}
      {...props}
    />
  )
}

export { Skeleton }
