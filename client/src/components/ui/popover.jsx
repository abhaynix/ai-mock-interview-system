import {
  PopoverClose as PopoverClosePrimitive,
  PopoverContent as PopoverContentPrimitive,
  PopoverDescription as PopoverDescriptionPrimitive,
  Popover as PopoverPrimitive,
  PopoverTitle as PopoverTitlePrimitive,
  PopoverTrigger as PopoverTriggerPrimitive,
} from '@ui-sdk/react/popover'
import { usePopupContainer } from '@/lib/popup-container'

import { cn } from '@/lib/utils'

function Popover(props) {
  const container = usePopupContainer()
  return <PopoverPrimitive container={container} {...props} />
}

function PopoverTrigger(props) {
  return <PopoverTriggerPrimitive {...props} />
}

/** A button that closes the popover, e.g. Cancel. Pass `render` to draw it as a Button. */
function PopoverClose(props) {
  return <PopoverClosePrimitive {...props} />
}

function PopoverContent({
  className,
  align = 'center',
  alignOffset = 0,
  side = 'bottom',
  sideOffset = 4,
  ...props
}) {
  return (
    <PopoverContentPrimitive
      align={align}
      alignOffset={alignOffset}
      side={side}
      sideOffset={sideOffset}
      className={cn(
        'glass-surface z-50 flex w-72 origin-(--transform-origin) flex-col gap-4 rounded-[var(--radius-md)] border border-border p-4 text-sm text-popover-foreground shadow-[var(--shadow-lg)] outline-hidden',
        className,
      )}
      {...props}
    />
  )
}

function PopoverHeader({
  className,
  ...props
}) {
  return (
    <div
      data-slot="popover-header"
      className={cn('flex flex-col gap-1 text-sm', className)}
      {...props}
    />
  )
}

function PopoverTitle({
  className,
  ...props
}) {
  return (
    <PopoverTitlePrimitive
      className={cn('text-sm font-semibold tracking-[-0.01em] text-foreground', className)}
      {...props}
    />
  )
}

function PopoverDescription({
  className,
  ...props
}) {
  return (
    <PopoverDescriptionPrimitive
      className={cn(
        'mt-0.5 text-sm leading-relaxed text-muted-foreground',
        className,
      )}
      {...props}
    />
  )
}

export {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
}
