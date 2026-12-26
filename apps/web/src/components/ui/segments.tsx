import * as React from "react"
import { cn } from "cn"

/** A few choices side by side, one of them chosen. Each is a Segment; name it with `aria-label` or `aria-labelledby`. */
function Segments({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      role="radiogroup"
      data-slot="segments"
      className={cn(
        "inline-grid w-fit max-w-full auto-cols-fr grid-flow-col rounded-md border bg-muted p-0.75",
        className
      )}
      {...props}
    />
  )
}

/** A radio button that looks like one part of its Segments. `children` name it. */
function Segment({
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"input">, "type">) {
  return (
    <label
      data-slot="segment"
      className={cn(
        "relative flex min-h-9 items-center justify-center gap-2 rounded-sm px-4 text-sm font-semibold text-muted-foreground transition-colors has-checked:bg-accent has-checked:text-accent-foreground has-checked:inset-ring has-checked:inset-ring-ring has-disabled:opacity-50 has-enabled:cursor-pointer has-enabled:hover:text-foreground [&_svg]:size-4 [&_svg]:shrink-0",
        className
      )}
    >
      {/* Covers the segment, so its focus ring goes around it. */}
      <input
        type="radio"
        className="absolute inset-0 appearance-none rounded-[inherit] enabled:cursor-pointer"
        {...props}
      />
      {children}
    </label>
  )
}

export { Segment, Segments }
