import { CaretDownIcon } from '@phosphor-icons/react'
import { AccordionHeader, AccordionItem as AccordionItemPrimitive, AccordionPanel, Accordion as AccordionPrimitive, AccordionTrigger as AccordionTriggerPrimitive } from '@ui-sdk/react/accordion'

import { cn } from '@/lib/utils'

/** Questions that open to their answers, one hairline between each. */
function Accordion({
  className,
  ...props
}) {
  return <AccordionPrimitive data-slot="accordion" className={cn('flex w-full flex-col', className)} {...props} />
}

function AccordionItem({
  className,
  ...props
}) {
  return <AccordionItemPrimitive data-slot="accordion-item" className={cn('border-b border-border last:border-b-0', className)} {...props} />
}

/** The row you press: its label in tracked capitals, a caret that turns over when open. */
function AccordionTrigger({
  className,
  children,
  ...props
}) {
  return (
    <AccordionHeader className="flex">
      <AccordionTriggerPrimitive
        data-slot="accordion-trigger"
        className={cn(
          'group/accordion-trigger flex flex-1 items-center justify-between gap-4 py-4 text-left text-xs font-semibold tracking-wider uppercase outline-none hover:text-foreground/80 focus-visible:ring-2 focus-visible:ring-ring/30 disabled:pointer-events-none disabled:opacity-50',
          className,
        )}
        {...props}
      >
        {children}
        <CaretDownIcon
          aria-hidden="true"
          className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-(--motion-fast) ease-(--motion-ease) group-data-open/accordion-trigger:rotate-180"
        />
      </AccordionTriggerPrimitive>
    </AccordionHeader>
  )
}

function AccordionContent({
  className,
  children,
  ...props
}) {
  return (
    <AccordionPanel data-slot="accordion-content" className="overflow-hidden text-sm" {...props}>
      <div className={cn('pb-4 leading-relaxed text-muted-foreground', className)}>{children}</div>
    </AccordionPanel>
  )
}

export { Accordion, AccordionContent, AccordionItem, AccordionTrigger }
