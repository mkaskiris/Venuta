import * as React from "react"
import { cn } from "cn"
import { XIcon } from "lucide-react"
import { Dialog as DialogPrimitive } from "radix-ui"

import { Button } from "#/components/ui/button"
import { useOpenerFocus } from "#/components/ui/use-opener-focus"
import { m } from "#/paraglide/messages"

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-black/70 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 motion-reduce:animate-none!",
        className
      )}
      {...props}
    />
  )
}

const placements = {
  center:
    "top-[50%] left-[50%] max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] rounded-xl data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 sm:max-w-lg",
  bottom:
    "inset-x-0 bottom-0 max-h-[88dvh] overflow-y-auto rounded-t-xl border-x-0 border-b-0 pb-[max(1.5rem,env(safe-area-inset-bottom))] data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom",
}

function DialogContent({
  className,
  children,
  pending = false,
  placement = "center",
  onOpenAutoFocus,
  onCloseAutoFocus,
  onEscapeKeyDown,
  onInteractOutside,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  /** Something is being saved, so neither the ✕, Escape nor a press outside closes the dialog. */
  pending?: boolean
  /** `bottom` is a sheet along the screen's bottom edge, for choices on a phone. */
  placement?: keyof typeof placements
}) {
  const openerFocus = useOpenerFocus({ onOpenAutoFocus, onCloseAutoFocus })
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          "fixed z-50 grid w-full gap-4 border bg-popover p-6 text-popover-foreground duration-200 outline-none data-[state=closed]:animate-out data-[state=open]:animate-in motion-reduce:animate-none!",
          placements[placement],
          className
        )}
        {...openerFocus}
        {...props}
        onEscapeKeyDown={(event) => (pending ? event.preventDefault() : onEscapeKeyDown?.(event))}
        onInteractOutside={(event) => (pending ? event.preventDefault() : onInteractOutside?.(event))}
      >
        {children}
        <div className="absolute top-4 right-4">
          <DialogPrimitive.Close asChild>
            <Button variant="ghost" size="icon" pending={pending}>
              <XIcon aria-hidden />
              <span className="sr-only">{m.dialog_close()}</span>
            </Button>
          </DialogPrimitive.Close>
        </div>
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex min-w-0 flex-col gap-2 px-8 text-center wrap-anywhere sm:pl-0 sm:text-left", className)}
      {...props}
    />
  )
}

const scrollToMessage = (message: HTMLElement | null) => message?.scrollIntoView({ block: "nearest" })

/**
 * Holds what a dialog says after a press, such as why a save was refused, and scrolls the dialog
 * just far enough to show it. Empty while there is nothing to say.
 */
function DialogMessage({ children }: { children: React.ReactNode }) {
  return children ? (
    <div ref={scrollToMessage} data-slot="dialog-message" className="scroll-m-4">
      {children}
    </div>
  ) : null
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    />
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-2xl leading-tight", className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-sm text-muted-foreground", className)}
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
  DialogMessage,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
