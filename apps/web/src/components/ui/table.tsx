import * as React from "react"
import { cn } from "cn"

/*
 * Fills a Card's width and never scrolls: text wraps, and below `lg` each row is a block of two
 * columns, in which a cell places itself, with the headers left to screen readers. Every part sets
 * its role, because browsers drop a table's own once CSS lays it out as blocks.
 */

function Table({ className, ...props }: React.ComponentProps<"table">) {
  return (
    <div
      data-slot="table-container"
      className="relative w-full"
    >
      <table
        role="table"
        data-slot="table"
        className={cn("w-full caption-bottom border-t text-sm tabular-nums max-lg:block lg:table-fixed", className)}
        {...props}
      />
    </div>
  )
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      role="rowgroup"
      data-slot="table-header"
      className={cn("[&_tr]:border-b max-lg:sr-only", className)}
      {...props}
    />
  )
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      role="rowgroup"
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0 max-lg:block", className)}
      {...props}
    />
  )
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      role="rowgroup"
      data-slot="table-footer"
      className={cn(
        "border-t bg-muted font-medium [&>tr]:last:border-b-0",
        className
      )}
      {...props}
    />
  )
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      role="row"
      data-slot="table-row"
      className={cn(
        "border-b transition-colors hover:bg-muted has-aria-expanded:bg-muted data-[state=selected]:bg-muted",
        "max-lg:grid max-lg:grid-cols-[minmax(0,1fr)_fit-content(10rem)] max-lg:gap-x-4 max-lg:gap-y-2.5 max-lg:px-(--card-x) max-lg:py-3.5",
        className
      )}
      {...props}
    />
  )
}

/** Lines the outer columns up with the rest of the Card. */
const cardEdges =
  "lg:first:pl-(--card-x) lg:last:pr-(--card-x)"

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      role="columnheader"
      data-slot="table-head"
      className={cn(
        "px-3 py-2 text-left align-middle text-xs font-medium whitespace-nowrap text-muted-foreground [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
        cardEdges,
        className
      )}
      {...props}
    />
  )
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return (
    <td
      role="cell"
      data-slot="table-cell"
      className={cn(
        "px-3 py-2.5 align-middle wrap-anywhere max-lg:p-0 [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
        cardEdges,
        className
      )}
      {...props}
    />
  )
}

function TableCaption({
  className,
  ...props
}: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 px-(--card-x) text-sm text-muted-foreground max-lg:block", className)}
      {...props}
    />
  )
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
}
