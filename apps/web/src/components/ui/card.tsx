import * as React from "react"
import { cn } from "cn"

function Card({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card"
      className={cn(
        "flex flex-col gap-6 rounded-lg border bg-card py-6 text-card-foreground",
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
        "@container/card-header grid auto-rows-min grid-rows-[auto_auto] items-start gap-2 px-6 has-data-[slot=card-action]:grid-cols-[1fr_auto] [.border-b]:pb-6",
        className
      )}
      {...props}
    />
  )
}

function CardTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-title"
      className={cn("font-display text-2xl leading-tight tracking-[0.01em] uppercase", className)}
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
      className={cn("px-6", className)}
      {...props}
    />
  )
}

function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-footer"
      className={cn("flex items-center px-6 [.border-t]:pt-6", className)}
      {...props}
    />
  )
}

/** A torn-ticket rule across a Card: a dashed line notched at both edges. */
function CardPerforation({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-perforation"
      aria-hidden="true"
      className={cn(
        "relative border-t-2 border-dashed before:absolute before:-top-2.5 before:-left-2.5 before:size-5 before:rounded-full before:bg-background after:absolute after:-top-2.5 after:-right-2.5 after:size-5 after:rounded-full after:bg-background",
        className
      )}
      {...props}
    />
  )
}

function StubPanel({
  barcode = false,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & { barcode?: boolean }) {
  return (
    <div
      data-slot="stub-panel"
      className={cn("flex overflow-hidden bg-gold text-black", className)}
      {...props}
    >
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-3 p-5">
        {children}
      </div>
      <div
        aria-hidden="true"
        className="relative w-1/6 max-w-17 border-l-2 border-dashed border-[#715519] before:absolute before:-top-2.5 before:-left-3 before:size-5 before:rounded-full before:bg-background after:absolute after:-bottom-2.5 after:-left-3 after:size-5 after:rounded-full after:bg-background"
      >
        {barcode && (
          <svg
            className="absolute inset-x-1/4 top-[9%] h-[82%] w-1/2"
            viewBox="0 0 32 264"
            preserveAspectRatio="none"
          >
            <path
              d="M16 0v264"
              stroke="currentColor"
              strokeWidth="32"
              strokeDasharray="2 2 1 3 2.7 1.3 1 3 1.5 2.5 2.8 1.2 1 3 1 3 3 1"
            />
          </svg>
        )}
      </div>
    </div>
  )
}

export {
  StubPanel,
  Card,
  CardPerforation,
  CardHeader,
  CardFooter,
  CardTitle,
  CardAction,
  CardDescription,
  CardContent,
}
