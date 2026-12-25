import * as React from "react"
import { cn } from "cn"

/*
 * Every part sets its role: browsers drop a table's own roles once CSS lays it out as blocks,
 * as the card layout does.
 */

const layouts = {
  /** As wide as its content, scrolling sideways when that doesn't fit. */
  default: { container: "overflow-x-auto", table: "" },
  /**
   * Fills a Card's width and never scrolls: text wraps, and below `lg` each row is a block of two
   * columns, in which a cell places itself, with the headers left to screen readers.
   */
  card: {
    container: "",
    table: "border-t max-lg:block lg:table-fixed",
  },
}

function Table({
  layout = "default",
  className,
  ...props
}: React.ComponentProps<"table"> & { layout?: keyof typeof layouts }) {
  return (
    <div
      data-slot="table-container"
      className={cn("relative w-full", layouts[layout].container)}
    >
      <table
        role="table"
        data-slot="table"
        data-layout={layout}
        className={cn("group/table w-full caption-bottom text-sm tabular-nums", layouts[layout].table, className)}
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
      className={cn("border-t [&_tr]:border-b group-data-[layout=card]/table:max-lg:sr-only", className)}
      {...props}
    />
  )
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      role="rowgroup"
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0 group-data-[layout=card]/table:max-lg:block", className)}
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
        "group-data-[layout=card]/table:max-lg:grid group-data-[layout=card]/table:max-lg:grid-cols-[minmax(0,1fr)_auto] group-data-[layout=card]/table:max-lg:gap-x-4 group-data-[layout=card]/table:max-lg:gap-y-2.5 group-data-[layout=card]/table:max-lg:px-(--card-x) group-data-[layout=card]/table:max-lg:py-3.5",
        className
      )}
      {...props}
    />
  )
}

/** Lines the outer columns up with the rest of the Card. */
const cardEdges =
  "group-data-[layout=card]/table:lg:first:pl-(--card-x) group-data-[layout=card]/table:lg:last:pr-(--card-x)"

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
        "px-3 py-2.5 align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
        "group-data-[layout=card]/table:whitespace-normal group-data-[layout=card]/table:wrap-anywhere group-data-[layout=card]/table:max-lg:p-0",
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
      className={cn("mt-4 text-sm text-muted-foreground", className)}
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
