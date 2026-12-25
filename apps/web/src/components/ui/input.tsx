import * as React from "react"
import { cn } from "cn"
import { fieldStyles } from "./field-styles"

const sizes = {
  default: "h-10",
  lg: "h-12 md:text-base",
  /** A short one-time code, spaced so its digits are easy to compare. */
  code: "h-15 pl-[calc(--spacing(3)+0.42em)] text-center text-2xl font-bold tracking-[0.42em] tabular-nums md:text-2xl",
}

export type InputSize = keyof typeof sizes

function Input({
  className,
  type,
  size = "default",
  ...props
}: Omit<React.ComponentProps<"input">, "size"> & { size?: InputSize }) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(fieldStyles, "py-1 [&[readonly]]:bg-muted [&[readonly]]:text-muted-foreground file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-semibold file:text-foreground", sizes[size], className)}
      {...props}
    />
  )
}

export { Input }
