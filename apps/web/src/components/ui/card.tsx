import * as React from "react"
import { cn } from "cn"
import { Slot } from "radix-ui"

/** The space inside a Card: down its edges, and between its parts. */
const cardSizes = {
  default: "[--card-x:--spacing(6)] [--card-y:--spacing(6)]",
  /** For the organizer pages, where several stand together. */
  compact: "[--card-x:--spacing(4)] [--card-y:--spacing(4)] sm:[--card-x:--spacing(5)] sm:[--card-y:--spacing(5)]",
}

function Card({
  size = "default",
  className,
  ...props
}: React.ComponentProps<"div"> & { size?: keyof typeof cardSizes }) {
  return (
    <div
      data-slot="card"
      data-size={size}
      className={cn(
        "group/card flex flex-col gap-(--card-y) card-surface py-(--card-y) text-card-foreground",
        cardSizes[size],
        className
      )}
      {...props}
    />
  )
}

function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        "@container/card-header grid auto-rows-min grid-rows-[auto_auto] items-start gap-2 px-(--card-x) group-data-[size=compact]/card:gap-1 has-data-[slot=card-action]:grid-cols-[1fr_auto] [.border-b]:pb-(--card-y)",
        className
      )}
      {...props}
    />
  )
}

function CardTitle({
  as: Title = "div",
  className,
  ...props
}: React.ComponentProps<"div"> & { as?: "div" | "h2" | "h3" }) {
  return (
    <Title
      data-slot="card-title"
      className={cn("text-xl leading-tight font-bold tracking-[-0.025em] group-data-[size=compact]/card:text-lg", className)}
      {...props}
    />
  )
}

function CardDescription({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

function CardAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-action"
      className={cn(
        "col-start-2 row-span-2 row-start-1 self-start justify-self-end",
        className
      )}
      {...props}
    />
  )
}

function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-content"
      className={cn("px-(--card-x)", className)}
      {...props}
    />
  )
}

function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-footer"
      className={cn("flex items-center px-(--card-x) [.border-t]:pt-(--card-y)", className)}
      {...props}
    />
  )
}

/** A Card's list. As its last part it reaches the bottom edge. Each `li` holds one CardRow. */
function CardRows({ className, ...props }: React.ComponentProps<"ul">) {
  return (
    <ul
      data-slot="card-rows"
      className={cn(
        "divide-y overflow-hidden border-t first:-mt-(--card-y) first:rounded-t-lg first:border-t-0 last:-mb-(--card-y) last:rounded-b-lg not-last:border-b",
        className
      )}
      {...props}
    />
  )
}

/** One row of CardRows. With `asChild` it can be a link that fills the row. */
function CardRow({
  asChild = false,
  className,
  ...props
}: React.ComponentProps<"div"> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "div"
  return (
    <Comp
      data-slot="card-row"
      className={cn(
        "flex items-center gap-3.5 px-(--card-x) py-3.5 focus-visible:-outline-offset-2 [a]:no-underline [a]:hover:bg-muted",
        className
      )}
      {...props}
    />
  )
}

/** A torn-ticket rule across a Card. */
function CardPerforation({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-perforation"
      aria-hidden="true"
      className={cn("border-t-2 border-dashed border-input", className)}
      {...props}
    />
  )
}

export {
  Card,
  CardPerforation,
  CardRows,
  CardRow,
  CardHeader,
  CardFooter,
  CardTitle,
  CardAction,
  CardDescription,
  CardContent,
}
