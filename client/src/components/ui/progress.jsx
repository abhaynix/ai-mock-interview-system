
import {
  ProgressIndicator as ProgressIndicatorPrimitive,
  ProgressLabel as ProgressLabelPrimitive,
  Progress as ProgressPrimitive,
  ProgressTrack as ProgressTrackPrimitive,
  ProgressValue as ProgressValuePrimitive,
} from '@ui-sdk/react/progress'
import { cn } from '@/lib/utils'

function Progress({
  className,
  children,
  value,
  ...props
}) {
  return (
    <ProgressPrimitive
      value={value}
      data-slot="progress"
      className={cn('flex flex-wrap gap-3', className)}
      {...props}
    >
      {children}
      <ProgressTrack>
        <ProgressIndicator />
      </ProgressTrack>
    </ProgressPrimitive>
  )
}

function ProgressTrack({
  className,
  ...props
}) {
  return (
    <ProgressTrackPrimitive
      className={cn(
        'relative flex h-1.5 w-full items-center overflow-hidden rounded-full bg-[var(--surface-grouped)]',
        className,
      )}
      data-slot="progress-track"
      {...props}
    />
  )
}

function ProgressIndicator({
  className,
  ...props
}) {
  return (
    <ProgressIndicatorPrimitive
      data-slot="progress-indicator"
      className={cn('h-full rounded-full bg-primary transition-[width] duration-300 ease-out motion-reduce:transition-none', className)}
      {...props}
    />
  )
}

function ProgressLabel({
  className,
  ...props
}) {
  return (
    <ProgressLabelPrimitive
      className={cn('text-xs font-medium tracking-normal', className)}
      data-slot="progress-label"
      {...props}
    />
  )
}

function ProgressValue({
  className,
  ...props
}) {
  return (
    <ProgressValuePrimitive
      className={cn(
        'ml-auto text-sm text-muted-foreground tabular-nums',
        className,
      )}
      data-slot="progress-value"
      {...props}
    />
  )
}

export {
  Progress,
  ProgressIndicator,
  ProgressLabel,
  ProgressTrack,
  ProgressValue,
}
