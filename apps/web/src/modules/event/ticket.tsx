import { type Admission, sessionDate, type TicketLook } from '@venuta/core/rules'
import type { ReactNode } from 'react'
import { barcodeDashes, barcodePath } from '#/modules/event/ticket-barcode'
import { ticketCode } from '#/modules/event/ticket-code'
import { ticketDate } from '#/modules/event/ticket-date'
import { formatClockTime, formatDay } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'

const line =
  'justify-between gap-x-[4cqw] border-current text-[max(9px,3.2cqw)] leading-normal font-bold tracking-[0.08em] uppercase @max-[8rem]:tracking-normal'

const fadedFace =
  'data-faded:contrast-78 data-faded:brightness-108 data-faded:saturate-50 dark:data-faded:contrast-100 dark:data-faded:brightness-74 dark:data-faded:saturate-58'

/** A ticket's outline in its look: a body, and a stub below the notches and the tear line. */
function TicketShape({
  className = '',
  faded = false,
  stub,
  children,
}: {
  className?: string
  faded?: boolean
  stub: ReactNode
  children: ReactNode
}) {
  return (
    // The mask would cut the shadow off, so it is on an element of its own.
    <div
      className={
        faded
          ? 'filter-[drop-shadow(0_5cqw_7cqw_#0004)]'
          : 'filter-[drop-shadow(0_5cqw_7cqw_var(--look-shade))]'
      }
    >
      <div
        data-faded={faded || undefined}
        className={`${fadedFace} ${className} relative flex aspect-[4/6.6] flex-col overflow-hidden rounded-[5.2cqw] [background:var(--look)] text-look-foreground [--tear:calc(100%-25cqw)] [mask:radial-gradient(circle_3.7cqw_at_0_var(--tear),#0000_97%,#000)_intersect,radial-gradient(circle_3.7cqw_at_100%_var(--tear),#0000_97%,#000)]`}
      >
        <div className="flex min-h-0 flex-1 flex-col px-[6.8cqw] pt-[6.3cqw] pb-[5.6cqw]">
          {children}
        </div>
        <div className="relative h-[25cqw] shrink-0 px-[6.8cqw] py-[5.8cqw]">
          <div className="absolute inset-x-[5.8cqw] -top-px border-t-2 border-dashed border-current/55" />
          {stub}
        </div>
      </div>
    </div>
  )
}

/** On its own, less than its share of the width where the two lines wouldn't fit; and on one line below a banner. */
const dateSizes = {
  day: { alone: 'text-[min(53.24cqw,47cqh)]', banner: 'gap-[5cqw] text-[20cqw]' },
  days: { alone: 'text-[min(33cqw,47cqh)]', banner: 'gap-[5cqw] text-[20cqw]' },
  months: { alone: 'text-[min(23cqw,47cqh)]', banner: 'gap-[2.5cqw] text-[12.5cqw]' },
}

type TicketSession = { id: string; title: string; day: number; startsAt: string }

const mostSlots = 5

/** A place for each of the ticket's `count` Sessions, filled by those picked; past `mostSlots`, how many more. */
function SessionSlots({
  count,
  sessions,
  event,
}: {
  count: number
  sessions: TicketSession[]
  event: Parameters<typeof ticketDate>[1] | null
}) {
  const shown = count > mostSlots ? mostSlots - 1 : count
  const many = count > 2
  return (
    <div
      data-slot="ticket-slots"
      className={`flex min-h-0 flex-1 flex-col justify-center py-[3cqw] leading-tight ${many ? 'gap-[2.2cqw]' : 'gap-[4cqw]'}`}
    >
      {Array.from({ length: shown }, (_, index) => {
        const session = sessions[index]
        return (
          <p
            // biome-ignore lint/suspicious/noArrayIndexKey: a slot is its place on the ticket.
            key={index}
            data-slot="ticket-session"
            data-filled={session ? true : undefined}
            className={`flex flex-col justify-center rounded-[3cqw] border-[1.5px] border-dashed border-current/50 transition-colors data-filled:border-solid data-filled:border-current data-filled:bg-white/35 motion-reduce:transition-none ${many ? 'px-[3.5cqw] py-[1.8cqw]' : 'min-h-[22cqw] px-[4cqw] py-[3.2cqw]'}`}
          >
            {/* No room for both lines on a small ticket. */}
            <span
              className={`truncate text-[max(9px,3.8cqw)] font-semibold ${many ? '@max-[10rem]:hidden' : ''}`}
            >
              {session && event
                ? `${formatDay(sessionDate(event, session.day), 'short')} ${formatClockTime(session.startsAt)}`
                : m.ticket_session_empty({ number: index + 1 })}
            </span>{' '}
            <span className="truncate text-[max(10px,5cqw)] font-bold">
              {session?.title ?? m.ticket_session_choose()}
            </span>
          </p>
        )
      })}
      {count > shown ? (
        <p className="text-center text-[max(10px,4.4cqw)] font-bold">
          {m.ticket_sessions_more({ count: count - shown })}
        </p>
      ) : null}
    </div>
  )
}

/**
 * The ticket of a Ticket Type, in its look, with an Attendee's name once there is one and a badge
 * for a `quantity`. A `stamp`, such as "Sold out", fades it. The Event's banner takes the place of the large date, and
 * on a ticket for a number of Sessions their slots do, when `slotsShown`. A start that isn't
 * known yet leaves its places marked. The date is its own: that of its days or Sessions, or of the
 * whole Event. It fills its container's width and scales with it.
 */
export function Ticket({
  look,
  orgName,
  ticketType,
  admits = { kind: 'event' },
  sessions = [],
  slotsShown = true,
  startsAt,
  endsAt,
  timeKnown = true,
  timeZone,
  bannerUrl = null,
  stamp = null,
  attendeeName = '',
  quantity = 0,
}: {
  look: TicketLook
  orgName: string
  ticketType: string
  admits?: Admission | undefined
  /** Those picked, in agenda order. */
  sessions?: TicketSession[]
  slotsShown?: boolean
  /** Null while an Event's form holds no date. */
  startsAt: Date | null
  endsAt: Date | null
  /** False while only the date of `startsAt` is known. */
  timeKnown?: boolean
  timeZone: string
  /** Decorative here: whoever shows the ticket names the banner. */
  bannerUrl?: string | null
  stamp?: string | null
  attendeeName?: string
  quantity?: number
}) {
  const event = startsAt && { startsAt, endsAt: endsAt ?? startsAt, timeZone }
  const date = event && ticketDate({ admits, sessions }, event)
  const slots = admits.kind === 'sessions' && slotsShown ? { count: admits.count, sessions } : null
  const dateSize = dateSizes[date?.span ?? 'day']
  return (
    <div data-slot="ticket" data-look={look} className="@container relative">
      <TicketShape className="ticket-face" faded={stamp !== null} stub={<Barcode />}>
        {/* Each name gets what the other leaves, and half when both are long. */}
        <p
          className={`${line} grid grid-cols-[auto_auto] ${bannerUrl && !slots ? 'pb-[3.2cqw]' : 'border-b pb-[3.6cqw]'}`}
        >
          <span className="truncate">{orgName}</span>
          <span className="truncate">{ticketType}</span>
        </p>
        {slots ? (
          <SessionSlots {...slots} event={event} />
        ) : bannerUrl ? (
          // Shrinks on a small ticket, whose text can't.
          <img
            src={bannerUrl}
            alt=""
            draggable={false}
            className="aspect-square h-[86.4cqw] min-h-0 shrink self-center rounded-[2.4cqw] object-cover"
          />
        ) : null}
        {slots ? null : (
          <p
            className={`flex items-center justify-center font-ticket leading-[1.06] whitespace-nowrap uppercase ${bannerUrl ? 'flex-[1_0_auto]' : 'min-h-0 flex-1 [container-type:size]'}`}
          >
            <span
              className={`flex items-center ${bannerUrl ? dateSize.banner : `flex-col ${dateSize.alone}`}`}
            >
              {date ? (
                <>
                  <span>{date.lines[0]}</span>
                  <span>{date.lines[1]}</span>
                </>
              ) : (
                <span className="opacity-25">?</span>
              )}
            </span>
          </p>
        )}
        <p className={`${line} flex flex-wrap border-t pt-[3.6cqw] whitespace-nowrap`}>
          <span className="max-w-full truncate">
            {attendeeName ||
              (date
                ? `${slots ? date.lines.join(' ') : date.weekday} · ${date.year}`
                : m.ticket_date_unknown())}
          </span>
          {date && !date.fromStart ? null : (
            <span>
              {startsAt && timeKnown
                ? startsAt.toLocaleString(getLocale(), {
                    hour: 'numeric',
                    minute: '2-digit',
                    timeZoneName: 'short',
                    timeZone,
                  })
                : m.ticket_time_unknown()}
            </span>
          )}
        </p>
      </TicketShape>
      {stamp ? (
        <p className="absolute top-[91.5%] left-1/2 -translate-1/2 -rotate-4 rounded-[2.4cqw] bg-[#14161c] px-[6cqw] py-[2.6cqw] font-ticket text-[11.5cqw] leading-none whitespace-nowrap text-white uppercase">
          {stamp}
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

function Barcode() {
  return (
    <svg aria-hidden="true" className="size-full" viewBox="0 0 264 32" preserveAspectRatio="none">
      <path
        d={barcodePath}
        stroke="currentColor"
        strokeWidth="32"
        strokeDasharray={barcodeDashes}
      />
    </svg>
  )
}

/** The back of a ticket: the QR code of its `checkInToken`, called `label`, and who holds it. */
export function TicketBack({
  look,
  title,
  ticketType,
  checkInToken,
  label,
  holder,
  hint,
}: {
  look: TicketLook
  title: string
  ticketType: string
  checkInToken: string
  label: string
  holder: string
  hint: string
}) {
  return (
    <BackShape look={look} top={[title, ticketType]} stub={[holder, hint]}>
      <div className="m-auto w-[80cqw] overflow-hidden rounded-[3cqw]">
        <QrCode checkInToken={checkInToken} label={label} />
      </div>
    </BackShape>
  )
}

/** The back of an ended Event's ticket. The stamp is for fun, and says nothing about Check-in. */
export function StampedBack({
  look,
  title,
  orgName,
  ticketType,
  holder,
}: {
  look: TicketLook
  title: string
  orgName: string
  ticketType: string
  holder: string
}) {
  return (
    <BackShape look={look} top={[ticketType, orgName]} stub={[holder, ticketType]}>
      <div className="m-auto grid w-full justify-items-center gap-[8cqw] text-center">
        <p className="-rotate-8 rounded-[3cqw] border-[1cqw] border-current px-[5cqw] py-[2.5cqw] font-ticket text-[13cqw] leading-[1.1] whitespace-nowrap uppercase">
          {m.my_tickets_stamp()}
        </p>
        <p className="line-clamp-4 w-full text-[max(12px,5cqw)] leading-snug font-bold wrap-anywhere">
          {title}
        </p>
      </div>
    </BackShape>
  )
}

/** A ticket's outline from behind, with two names on its `top` line and two lines on its stub. */
function BackShape({
  look,
  top,
  stub,
  children,
}: {
  look: TicketLook
  top: [string, string]
  stub: [string, string]
  children: ReactNode
}) {
  return (
    <div data-slot="ticket-back" data-look={look} className="@container relative">
      <TicketShape
        stub={
          <div className="flex h-full flex-col justify-center leading-snug">
            <p className="truncate text-[max(12px,4.6cqw)] font-bold">{stub[0]}</p>
            <p className="truncate text-[max(10px,3.2cqw)] font-semibold">{stub[1]}</p>
          </div>
        }
      >
        <p className={`${line} grid grid-cols-[auto_auto] border-b pb-[3.6cqw]`}>
          <span className="truncate">{top[0]}</span>
          <span className="truncate">{top[1]}</span>
        </p>
        {children}
      </TicketShape>
    </div>
  )
}

/** Dark modules on white, with the 4-module quiet zone scanners need, in any colour scheme. */
function QrCode({ checkInToken, label }: { checkInToken: string; label: string }) {
  const { size, path } = ticketCode(checkInToken)
  const quietZone = 4
  const side = size + 2 * quietZone
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`${-quietZone} ${-quietZone} ${side} ${side}`}
      shapeRendering="crispEdges"
      className="block w-full"
    >
      <rect x={-quietZone} y={-quietZone} width={side} height={side} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  )
}

/** A Ticket Type's look as a small ticket on its side, with its notches and tear line but no text. */
export function SmallTicket({ look }: { look: TicketLook }) {
  return (
    <span
      aria-hidden="true"
      data-slot="small-ticket"
      data-look={look}
      className="relative h-10 w-15.5 shrink-0 rounded-sm [background:var(--look)] [mask:radial-gradient(circle_5px_at_74%_0,#0000_97%,#000)_intersect,radial-gradient(circle_5px_at_74%_100%,#0000_97%,#000)]"
    >
      <span className="absolute inset-y-2 left-[74%] border-l-2 border-dashed border-look-foreground/45" />
    </span>
  )
}

/** A Ticket Type's look as a small ticket without text, beside its name. */
export function TicketSwatch({ look, faded = false }: { look: TicketLook; faded?: boolean }) {
  return (
    <span
      aria-hidden="true"
      data-slot="ticket-swatch"
      data-look={look}
      data-faded={faded || undefined}
      className={`${fadedFace} h-8.5 w-6.5 shrink-0 rounded-[5px] [background:var(--look)]`}
    />
  )
}
