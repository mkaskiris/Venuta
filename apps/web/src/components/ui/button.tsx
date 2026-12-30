import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { LoaderCircle } from "lucide-react"
import { Slot } from "radix-ui"

const buttonVariants = cva(
  "inline-flex max-w-full items-center justify-center gap-2 rounded-full text-center text-sm font-semibold transition-[color,background-color,filter,scale] not-aria-disabled:active:brightness-90 motion-safe:not-aria-disabled:active:scale-95 disabled:pointer-events-none disabled:opacity-50 aria-disabled:opacity-50 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-linear-120 from-primary to-primary-end text-primary-foreground shadow-primary hover:brightness-95",
        destructive:
          "bg-destructive text-destructive-foreground hover:brightness-95",
        outline:
          "border border-input bg-transparent text-foreground hover:bg-accent hover:text-accent-foreground aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background",
        secondary:
          "bg-secondary text-secondary-foreground hover:brightness-95",
        ghost:
          "hover:bg-accent hover:text-accent-foreground",
        /* On top of an image, whatever its colours. */
        overlay:
          "border border-white/40 bg-black/70 text-white hover:bg-destructive hover:text-destructive-foreground",
        link: "font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground",
      },
      size: {
        default: "min-h-10 px-4 py-2 has-[>svg]:px-3",
        xs: "min-h-6 gap-1 px-2 text-xs has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "min-h-8 gap-1.5 px-3 has-[>svg]:px-2.5",
        lg: "min-h-12 px-6 text-[15px] has-[>svg]:px-4",
        icon: "size-10",
        "icon-xs": "size-6 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-8",
        "icon-lg": "size-12",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

// Also stops a submit button from sending its form. The button still takes the click: one that fell
// through to the page would move the focus there.
const ignorePress = (event: React.MouseEvent) => event.preventDefault()

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  pending = false,
  working = false,
  onClick,
  "aria-disabled": ariaDisabled,
  children,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
    /**
     * Unavailable only while something is saved or loaded. It ignores presses and keeps the focus,
     * which a browser takes away from a `disabled` button.
     */
    pending?: boolean
    /** Pending with what this button started, which shows a spinner beside its text. */
    working?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"
  const unavailable = pending || working || ariaDisabled

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      aria-disabled={unavailable}
      onClick={unavailable ? ignorePress : onClick}
      {...props}
    >
      {working && !asChild ? (
        <>
          <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />
          {children}
        </>
      ) : (
        children
      )}
    </Comp>
  )
}

export { Button, buttonVariants }
