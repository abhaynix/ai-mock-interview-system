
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
        'h-10 w-full min-w-0 border border-transparent border-b-input bg-transparent px-0 py-1 text-base transition-[color,border-color] outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-b-ring disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
        className,
      )}
      {...props}
    />
  )
}

export { Input }
