import { getLocale } from '#/paraglide/runtime'

const sizes = {
  sm: { tile: 'size-13.5 rounded-md', day: 'text-xl', month: 'text-xs' },
  lg: {
    tile: 'size-15.5 rounded-lg sm:size-21',
    day: 'text-2xl sm:text-[2.125rem]',
    month: 'text-sm sm:text-[1.1875rem]',
  },
}

/** An Event's day and month, as on its ticket. Decorative: the full date stands beside it as text. */
export function DateTile({
  startsAt,
  timeZone,
  size,
}: {
  startsAt: Date
  timeZone: string
  size: keyof typeof sizes
}) {
  const { tile, day, month } = sizes[size]
  const part = (options: Intl.DateTimeFormatOptions) =>
    startsAt.toLocaleDateString(getLocale(), { ...options, timeZone })
  return (
    <div
      data-slot="date-tile"
      data-look="aurora"
      aria-hidden="true"
      className={`grid shrink-0 content-center justify-items-center font-ticket uppercase [background:var(--look)] text-look-foreground ${tile}`}
    >
      <span className={`${day} leading-[1.08]`}>{part({ day: 'numeric' })}</span>
      <span className={`${month} leading-[1.08]`}>{part({ month: 'short' })}</span>
    </div>
  )
}
