
import { Input as InputPrimitive } from '@ui-sdk/react/input'

import { cn } from '@/lib/utils'

function Input({
  className,
  type,
  value,
  defaultValue,
  ...props
}) {
  return (
    <InputPrimitive
      type={type}
      value={value == null ? undefined : String(value)}
      defaultValue={defaultValue == null ? undefined : String(defaultValue)}
      className={cn(
        'h-10 w-full min-w-0 rounded-[var(--radius-sm)] border border-transparent bg-[var(--surface-grouped)] px-3.5 py-2 text-base transition-[color,background-color,border-color,box-shadow] duration-150 outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-[var(--tertiary-foreground)] focus-visible:border-primary focus-visible:bg-background focus-visible:ring-3 focus-visible:ring-primary/15 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
        className,
      )}
      {...props}
    />
  )
}

export { Input }
