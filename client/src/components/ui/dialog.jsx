
import { XIcon } from '@phosphor-icons/react'
import {
  DialogBackdrop,
  DialogClose as DialogClosePrimitive,
  DialogContent as DialogContentPrimitive,
  DialogDescription as DialogDescriptionPrimitive,
  Dialog as DialogPrimitive,
  DialogTitle as DialogTitlePrimitive,
  DialogTrigger as DialogTriggerPrimitive,
} from '@ui-sdk/react/dialog'
import { Button } from '@/components/ui/button'
import { usePopupContainer } from '@/lib/popup-container'
import { cn } from '@/lib/utils'

function Dialog(props) {
  const container = usePopupContainer()
  return <DialogPrimitive container={container} {...props} />
}

function DialogTrigger(props) {
  return <DialogTriggerPrimitive {...props} />
}

// ui-sdk dialogs open in the browser's top layer where they're rendered, so there's
// nothing to portal; kept for existing trees.
function DialogPortal({
  children
}) {
  return children
}

function DialogClose(props) {
  return <DialogClosePrimitive {...props} />
}

function DialogOverlay({
  className,
  ...props
}) {
  return (
    <DialogBackdrop
      className={cn(
        'fixed inset-0 isolate z-50 bg-[var(--surface-scrim)] supports-backdrop-filter:backdrop-blur-sm',
        className,
      )}
      {...props}
    />
  )
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  ...props
}) {
  return (
    <>
      <DialogOverlay />
      <DialogContentPrimitive
        className={cn(
          'glass-surface fixed top-1/2 left-1/2 z-50 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-6 rounded-[var(--radius-lg)] border border-border p-6 text-sm text-popover-foreground shadow-[var(--shadow-lg)] outline-none sm:max-w-md',
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogClosePrimitive
            render={
              <Button
                variant="ghost"
                className="absolute top-6 right-6 bg-transparent"
                size="icon-xs"
              />
            }
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </DialogClosePrimitive>
        )}
      </DialogContentPrimitive>
    </>
  )
}

function DialogHeader({
  className,
  ...props
}) {
  return (
    <div
      data-slot="dialog-header"
      className={cn('flex flex-col gap-2', className)}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        'flex flex-col-reverse gap-2 sm:flex-row sm:justify-end',
        className,
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogClosePrimitive render={<Button variant="outline" />}>
          Close
        </DialogClosePrimitive>
      )}
    </div>
  )
}

function DialogTitle({
  className,
  ...props
}) {
  return (
    <DialogTitlePrimitive
      className={cn(
        'font-heading text-lg leading-tight font-semibold tracking-[-0.015em] text-foreground',
        className,
      )}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}) {
  return (
    <DialogDescriptionPrimitive
      className={cn(
        'mt-0.5 text-sm leading-relaxed text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground',
        className,
      )}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
