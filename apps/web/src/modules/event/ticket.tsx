import type { TicketLook } from '@venuta/core/rules'
import { getLocale } from '#/paraglide/runtime'

/** Gives each of the two texts what the other leaves, and at least half when both are long. */
const stamp =
  'grid grid-cols-[auto_auto] justify-between gap-x-[4cqw] text-[max(9px,3.2cqw)] leading-normal font-bold tracking-[0.08em] uppercase'

/** The ticket of a Ticket Type, in its look. It fills its container's width and scales with it. */
export function Ticket({
  look,
  orgName,
  ticketType,
  startsAt,
  timeZone,
}: {
  look: TicketLook
  orgName: string
  ticketType: string
  startsAt: Date
  timeZone: string
}) {
  const at = new Date(startsAt)
  const part = (options: Intl.DateTimeFormatOptions) =>
    at.toLocaleString(getLocale(), { ...options, timeZone })
  return (
    <div data-slot="ticket" data-look={look} className="@container">
      {/* The mask would cut the shadow off, so it is on an element of its own. */}
      <div className="filter-[drop-shadow(0_5cqw_7cqw_var(--look-shade))]">
        <div className="flex aspect-[4/6.6] flex-col overflow-hidden rounded-[5.2cqw] [background:var(--look)] text-look-foreground [--tear:calc(100%-25cqw)] [mask:radial-gradient(circle_3.7cqw_at_0_var(--tear),#0000_97%,#000)_intersect,radial-gradient(circle_3.7cqw_at_100%_var(--tear),#0000_97%,#000)]">
          <div className="flex min-h-0 flex-1 flex-col px-[6.8cqw] pt-[6.3cqw] pb-[5.6cqw]">
            <p className={`${stamp} border-b border-current pb-[3.6cqw]`}>
              <span className="truncate">{orgName}</span>
              <span className="truncate">{ticketType}</span>
            </p>
            <p className="flex min-h-0 flex-1 flex-col items-center justify-center font-ticket text-[46cqw] leading-[1.06] whitespace-nowrap uppercase">
              <span>{part({ day: 'numeric' })}</span>
              <span>{part({ month: 'short' })}</span>
            </p>
            <p className={`${stamp} border-t border-current pt-[3.6cqw]`}>
              <span className="truncate">
                {part({ weekday: 'short' })} · {part({ year: 'numeric' })}
              </span>
              <span className="truncate">
                {part({ hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })}
              </span>
            </p>
          </div>
          <div className="relative h-[25cqw] shrink-0 px-[6.8cqw] py-[5.8cqw]">
            <div className="absolute inset-x-[5.8cqw] -top-px border-t-2 border-dashed border-current/55" />
            <svg
              aria-hidden="true"
              className="size-full"
              viewBox="0 0 264 32"
              preserveAspectRatio="none"
            >
              <path
                d="M0 16h264"
                stroke="currentColor"
                strokeWidth="32"
                strokeDasharray="2 2 1 3 2.7 1.3 1 3 1.5 2.5 2.8 1.2 1 3 1 3 3 1"
              />
            </svg>
          </div>
        </div>
      </div>
    </div>
  )
}

/** A Ticket Type's look as a small ticket without text, beside its name. */
export function TicketSwatch({ look }: { look: TicketLook }) {
  return (
    <span
      aria-hidden="true"
      data-slot="ticket-swatch"
      data-look={look}
      className="h-8.5 w-6.5 shrink-0 rounded-[5px] [background:var(--look)]"
    />
  )
}
