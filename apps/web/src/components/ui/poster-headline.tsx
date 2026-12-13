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
        "leading-[1.045] wrap-anywhere",
        size === "compact" ? "text-4xl sm:text-[2.75rem]" : "text-[clamp(2.75rem,7vw,4.8125rem)]",
        className
      )}
      {...props}
    />
  )
}
