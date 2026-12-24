import * as React from "react"
import { cn } from "cn"

function Card({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card"
      className={cn(
        "flex flex-col gap-6 rounded-lg border bg-card py-6 text-card-foreground shadow-card backdrop-blur-lg backdrop-saturate-130",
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

function CardTitle({
  as: Title = "div",
  className,
  ...props
}: React.ComponentProps<"div"> & { as?: "div" | "h2" }) {
  return (
    <Title
      data-slot="card-title"
      className={cn("text-xl leading-tight font-bold tracking-[-0.025em]", className)}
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

/** A ticket in the Aurora colours. The mask cuts a notch at each end of the tear line, so the page shows through. */
function StubPanel({
  barcode = false,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & { barcode?: boolean }) {
  return (
    <div
      data-slot="stub-panel"
      data-look="aurora"
      className={cn(
        "flex overflow-hidden rounded-lg [background:var(--look)] text-look-foreground [--stub:min(100%/6,4.25rem)] [--tear:calc(100%-var(--stub))] [mask:radial-gradient(circle_10px_at_var(--tear)_0,#0000_97%,#000)_intersect,radial-gradient(circle_10px_at_var(--tear)_100%,#0000_97%,#000)]",
        className
      )}
      {...props}
    >
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-3 p-5">
        {children}
      </div>
      <div
        aria-hidden="true"
        className="relative w-(--stub) shrink-0 border-l-2 border-dashed border-current/55"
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
