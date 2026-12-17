import { Textarea as TextareaPrimitive } from '@ui-sdk/react/textarea'
import { useCallback, useLayoutEffect, useRef } from 'react'

import { cn } from '@/lib/utils'

/* Why the value never reaches React: for a controlled <textarea>, React also rewrites its
   default text (the text inside the tag) on every keystroke. That is a change to the page,
   and with the app's many `:has()` rules Chrome then restyles most of the page each time:
   about 120ms a key in production, so fast typing lagged. So React sees a textarea with no
   value, and this component writes `value` (or the first `defaultValue`) onto the element
   itself, only when it differs: no change to the page, and the caret stays put. Callers
   still use `value` + `onChange`, or `defaultValue`, as with any textarea. */

function Textarea({
  className,
  value,
  defaultValue,
  ref,
  ...props
}) {
  const element = useRef(null)
  const initial = useRef(value ?? defaultValue)

  const setRef = useCallback(
    (el) => {
      element.current = el
      if (typeof ref === 'function') ref(el)
      else if (ref) ref.current = el
    },
    [ref],
  )

  // The first value, once, before paint: `value` if it is controlled, else `defaultValue`
  // (later values are the next effect's job).
  useLayoutEffect(() => {
    const el = element.current
    if (!el) return
    const first = initial.current
    if (first != null) el.value = String(first)
  }, [])

  // Controlled: after every render, the element shows `value` (as React would, so a change
  // the screen refuses is put back), written only when it differs.
  useLayoutEffect(() => {
    const el = element.current
    if (!el || value == null) return
    const next = String(value)
    if (el.value !== next) el.value = next
  })

  return (
    <TextareaPrimitive
      ref={setRef}
      className={cn(
        'flex field-sizing-content min-h-24 w-full resize-none rounded-[var(--radius-sm)] border border-transparent bg-[var(--surface-grouped)] px-3.5 py-2.5 text-base transition-[color,background-color,border-color,box-shadow] duration-150 outline-none placeholder:text-[var(--tertiary-foreground)] focus-visible:border-primary focus-visible:bg-background focus-visible:ring-3 focus-visible:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
        className,
      )}
      {...props}
    />
  )
}

export { Textarea }
