import type { TicketLook } from '@venuta/core/rules'
import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'

const stamp =
  'justify-between gap-x-[4cqw] border-current text-[max(9px,3.2cqw)] leading-normal font-bold tracking-[0.08em] uppercase @max-[8rem]:tracking-normal'

const soldOutFace =
  'data-sold-out:contrast-78 data-sold-out:brightness-108 data-sold-out:saturate-50 dark:data-sold-out:contrast-100 dark:data-sold-out:brightness-74 dark:data-sold-out:saturate-58'

/**
 * The ticket of a Ticket Type, in its look, with an Attendee's name once there is one and a badge
 * for a `quantity`. The Event's banner takes the place of the large date. It fills its container's width and scales with it.
 */
export function Ticket({
  look,
  orgName,
  ticketType,
  startsAt,
  timeZone,
  bannerUrl = null,
  soldOut = false,
  attendeeName = '',
  quantity = 0,
}: {
  look: TicketLook
  orgName: string
  ticketType: string
  startsAt: Date
  timeZone: string
  /** Decorative here: whoever shows the ticket names the banner. */
  bannerUrl?: string | null
  soldOut?: boolean
  attendeeName?: string
  quantity?: number
}) {
  const at = new Date(startsAt)
  const part = (options: Intl.DateTimeFormatOptions) =>
    at.toLocaleString(getLocale(), { ...options, timeZone })
  return (
    <div data-slot="ticket" data-look={look} className="@container relative">
      {/* The mask would cut the shadow off, so it is on an element of its own. */}
      <div
        className={
          soldOut
            ? 'filter-[drop-shadow(0_5cqw_7cqw_#0004)]'
            : 'filter-[drop-shadow(0_5cqw_7cqw_var(--look-shade))]'
        }
      >
        <div
          data-sold-out={soldOut || undefined}
          className={`${soldOutFace} ticket-face relative flex aspect-[4/6.6] flex-col overflow-hidden rounded-[5.2cqw] [background:var(--look)] text-look-foreground [--tear:calc(100%-25cqw)] [mask:radial-gradient(circle_3.7cqw_at_0_var(--tear),#0000_97%,#000)_intersect,radial-gradient(circle_3.7cqw_at_100%_var(--tear),#0000_97%,#000)]`}
        >
          <div className="flex min-h-0 flex-1 flex-col px-[6.8cqw] pt-[6.3cqw] pb-[5.6cqw]">
            {/* Each name gets what the other leaves, and half when both are long. */}
            <p
              className={`${stamp} grid grid-cols-[auto_auto] ${bannerUrl ? 'pb-[3.2cqw]' : 'border-b pb-[3.6cqw]'}`}
            >
              <span className="truncate">{orgName}</span>
              <span className="truncate">{ticketType}</span>
            </p>
            {bannerUrl ? (
              // Shrinks on a small ticket, whose text can't.
              <img
                src={bannerUrl}
                alt=""
                draggable={false}
                className="aspect-square h-[86.4cqw] min-h-0 shrink self-center rounded-[2.4cqw] object-cover"
              />
            ) : null}
            <p
              className={`flex items-center justify-center font-ticket leading-[1.06] whitespace-nowrap uppercase ${bannerUrl ? 'flex-[1_0_auto] text-[20cqw]' : 'min-h-0 flex-1 [container-type:size]'}`}
            >
              {/* The large date is 46% of the ticket's width, or less where its two lines wouldn't fit. */}
              <span
                className={`flex items-center ${bannerUrl ? 'gap-[5cqw]' : 'flex-col text-[min(53.24cqw,47cqh)]'}`}
              >
                <span>{part({ day: 'numeric' })}</span>
                <span>{part({ month: 'short' })}</span>
              </span>
            </p>
            <p className={`${stamp} flex flex-wrap border-t pt-[3.6cqw] whitespace-nowrap`}>
              <span className="max-w-full truncate">
                {attendeeName || `${part({ weekday: 'short' })} · ${part({ year: 'numeric' })}`}
              </span>
              <span>{part({ hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })}</span>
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
      {soldOut ? (
        <p className="absolute top-[91.5%] left-1/2 -translate-1/2 -rotate-4 rounded-[2.4cqw] bg-[#14161c] px-[6cqw] py-[2.6cqw] font-ticket text-[11.5cqw] leading-none whitespace-nowrap text-white uppercase">
          {m.registration_sold_out()}
        </p>
      ) : null}
      {quantity ? (
        <span
          data-slot="ticket-quantity"
          className="absolute -top-2.5 -right-2.5 grid h-[clamp(26px,12cqw,34px)] min-w-[clamp(26px,12cqw,34px)] place-items-center rounded-full bg-foreground px-1.5 text-[clamp(12px,5cqw,15px)] font-bold text-background shadow-[0_4px_14px_#0006]"
        >
          ×{quantity}
        </span>
      ) : null}
    </div>
  )
}

/** A Ticket Type's look as a small ticket without text, beside its name. */
export function TicketSwatch({ look, soldOut = false }: { look: TicketLook; soldOut?: boolean }) {
  return (
    <span
      aria-hidden="true"
      data-slot="ticket-swatch"
      data-look={look}
      data-sold-out={soldOut || undefined}
      className={`${soldOutFace} h-8.5 w-6.5 shrink-0 rounded-[5px] [background:var(--look)]`}
    />
  )
}
