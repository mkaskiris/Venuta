import type { ComponentProps } from "react"
import { cn } from "cn"

export function PosterHeadline({
  as: Heading = "h1",
  className,
  ...props
}: ComponentProps<"h1"> & { as?: "h1" | "h2" | "h3" }) {
  return (
    <Heading
      data-slot="poster-headline"
      className={cn("text-[clamp(2.75rem,7vw,4.8125rem)] leading-[1.045] wrap-anywhere", className)}
      {...props}
    />
  )
}
