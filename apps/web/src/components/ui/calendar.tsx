import * as React from "react"
import { cn } from "cn"
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import { DayPicker } from "react-day-picker"

import { buttonVariants } from "#/components/ui/button"
import { m } from "#/paraglide/messages"
import { getLocale } from "#/paraglide/runtime"

const inLocale = (options: Intl.DateTimeFormatOptions) => (date: Date) =>
  date.toLocaleDateString(getLocale(), options)

const filled =
  "[&>button]:bg-linear-120 [&>button]:from-primary [&>button]:to-primary-end [&>button]:font-bold [&>button]:text-primary-foreground"

/**
 * One month of days to choose from, with weeks from Monday. The `modifiers` `range_start`,
 * `range_middle` and `range_end` colour a span of days.
 */
function Calendar(props: React.ComponentProps<typeof DayPicker>) {
  return (
    <DayPicker
      data-slot="calendar"
      weekStartsOn={1}
      formatters={{
        formatCaption: inLocale({ month: "long", year: "numeric" }),
        formatWeekdayName: (date) => inLocale({ weekday: "short" })(date).slice(0, 2),
      }}
      labels={{
        labelGrid: inLocale({ month: "long", year: "numeric" }),
        labelWeekday: inLocale({ weekday: "long" }),
        labelDayButton: inLocale({ weekday: "long", day: "numeric", month: "long", year: "numeric" }),
        labelNav: () => m.calendar_months(),
        labelPrevious: () => m.calendar_previous_month(),
        labelNext: () => m.calendar_next_month(),
      }}
      classNames={{
        root: "w-fit p-4",
        months: "relative",
        nav: "absolute top-0 right-0 flex gap-1",
        button_previous: buttonVariants({ variant: "ghost", size: "icon-sm" }),
        button_next: buttonVariants({ variant: "ghost", size: "icon-sm" }),
        month_caption: "mb-2 flex h-8 items-center text-[15px] font-bold",
        month_grid: "border-collapse",
        weekday: "pb-1 text-xs font-semibold text-muted-foreground",
        day: "size-10 p-0 text-sm",
        day_button:
          "mx-auto grid size-9 place-items-center rounded-full font-medium tabular-nums hover:bg-accent disabled:pointer-events-none",
        disabled: "opacity-30",
        today: "relative after:absolute after:inset-x-0 after:bottom-1 after:mx-auto after:size-1 after:rounded-full after:bg-current",
        selected: filled,
        range_start: cn(filled, "bg-linear-to-r from-transparent from-50% to-accent to-50%"),
        range_middle: "bg-accent",
        range_end: cn(filled, "bg-linear-to-l from-transparent from-50% to-accent to-50%"),
      }}
      components={{
        Chevron: ({ orientation }) =>
          orientation === "left" ? <ChevronLeftIcon aria-hidden /> : <ChevronRightIcon aria-hidden />,
      }}
      {...props}
    />
  )
}

export { Calendar }
