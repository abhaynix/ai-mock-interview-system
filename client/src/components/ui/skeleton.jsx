import { cn } from '@/lib/utils'

function Skeleton({
  className,
  ...props
}) {
  return (
    <div
      data-slot="skeleton"
      className={cn('animate-pulse rounded-[var(--radius-sm)] bg-[var(--surface-grouped)] motion-reduce:animate-none', className)}
      {...props}
    />
  )
}

export { Skeleton }
