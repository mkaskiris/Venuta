import { getLocale } from '#/paraglide/runtime'

/** An Event's day and month, as on its ticket. Decorative: the full date stands beside it as text. */
export function DateTile({ startsAt, timeZone }: { startsAt: Date; timeZone: string }) {
  const part = (options: Intl.DateTimeFormatOptions) =>
    startsAt.toLocaleDateString(getLocale(), { ...options, timeZone })
  return (
    <div
      data-slot="date-tile"
      data-look="aurora"
      aria-hidden="true"
      className="grid size-15.5 shrink-0 content-center justify-items-center rounded-lg font-ticket leading-[1.08] uppercase [background:var(--look)] text-look-foreground sm:size-21"
    >
      <span className="text-2xl leading-[1.08] sm:text-[2.125rem]">{part({ day: 'numeric' })}</span>
      <span className="text-sm leading-[1.08] sm:text-[1.1875rem]">{part({ month: 'short' })}</span>
    </div>
  )
}
