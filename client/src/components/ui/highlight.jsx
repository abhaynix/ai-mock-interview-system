import * as React from 'react'

import { cn } from '@/lib/utils'

/**
 * The phrase a sentence turns on: full ink, a little heavier, with an orange line under it.
 * One per paragraph, so the eye finds the point without the page shouting.
 */
function Highlight({
 className,
 ...props
}) {
  return <span data-slot="highlight" className={cn('font-semibold text-foreground underline decoration-primary decoration-2 underline-offset-4', className)} {...props} />
}

export { Highlight }
