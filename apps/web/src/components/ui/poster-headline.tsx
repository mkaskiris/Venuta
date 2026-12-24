import type { ComponentProps } from "react"
import { cn } from "cn"

export function PosterHeadline({
  as: Heading = "h1",
  size = "default",
  className,
  ...props
}: ComponentProps<"h1"> & { as?: "h1" | "h2" | "h3"; size?: "default" | "compact" }) {
  return (
    <Heading
      data-slot="poster-headline"
      className={cn(
        "leading-[1.06] wrap-anywhere",
        size === "compact" ? "text-[1.75rem] sm:text-[2.125rem]" : "text-[2.125rem] sm:text-[3.125rem]",
        className
      )}
      {...props}
    />
  )
}
