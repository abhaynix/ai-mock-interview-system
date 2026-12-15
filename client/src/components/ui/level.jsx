import { cn } from '@/lib/utils'

const tones = {
  Easy: 'text-green-700 dark:text-green-400',
  Medium: 'text-yellow-700 dark:text-yellow-400',
  Hard: 'text-destructive'
}

/** Easy, Medium or Hard as a small coloured word in tracked capitals, with a square mark. */
function Level({
  level,
  className,
  ...props
}) {
  return (
    <span data-slot="level" className={cn('inline-flex items-center gap-1.5 text-[0.625rem] font-semibold tracking-widest uppercase', tones[level], className)} {...props}>
      <span className="size-1.5 bg-current" aria-hidden="true" />
      {level}
    </span>
  )
}

export { Level }
