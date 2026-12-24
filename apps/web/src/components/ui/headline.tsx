import type { ComponentProps } from "react"
import { cn } from "cn"

const sizes = {
  default: "text-[2.125rem] sm:text-[3.125rem]",
  compact: "text-[1.75rem] sm:text-[2.125rem]",
  card: "text-2xl leading-tight sm:text-[1.75rem]",
}

export function Headline({
  as: Heading = "h1",
  size = "default",
  className,
  ...props
}: ComponentProps<"h1"> & { as?: "h1" | "h2" | "h3"; size?: keyof typeof sizes }) {
  return (
    <Heading
      data-slot="headline"
      className={cn(
        "leading-[1.06] wrap-anywhere",
        sizes[size],
        className
      )}
      {...props}
    />
  )
}
