import { useQuery, useQueryClient, useSuspenseInfiniteQuery } from '@tanstack/react-query'
import { Link, Navigate } from '@tanstack/react-router'
import { admitsCheckIns, shortCodeOf } from '@venuta/core/rules'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { LoadMore } from '#/components/load-more'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Headline } from '#/components/ui/headline'
import { isCode } from '#/lib/orpc-errors'
import { personalEventsQuery, ticketCodesQuery, ticketsQuery } from '#/modules/event/event.queries'
import {
  EventTickets,
  holderOf,
  type TicketsPage,
  type YourTicket,
} from '#/modules/event/event-tickets'
import { MyTicketDetails } from '#/modules/event/my-ticket-details'
import { type PersonalEvent, PersonalEvents } from '#/modules/event/personal-events'
import { Ticket, TicketBack, TicketSwatch } from '#/modules/event/ticket'
import { StackDots, TicketStack, useTicketStack } from '#/modules/event/ticket-stack'
import { countdown, formatInZone, hasPassed } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'

/** Whether the Event belongs in the stack: a ticket for it can still be used or paid for. */
const isLive = ({ status, endsAt }: PersonalEvent) =>
  status !== 'cancelled' && status !== 'ticket_cancelled' && !hasPassed(endsAt)

/** A signed-out visitor never gets here, and an Event without tickets isn't worth asking for again. */
function useTickets(code: string | undefined, orderId?: string) {
  return useQuery({
    ...ticketsQuery(code ?? '', orderId),
    enabled: code !== undefined,
    retry: (failures, error) => !isCode(error, 'NOT_FOUND') && failures < 3,
    refetchInterval: (query) => (query.state.data?.checkout?.status === 'pending' ? 1500 : false),
  })
}

/**
 * The signed-in Person's tickets. The upcoming ones are a stack with the Event at URL segment
 * `event` in front, or else the soonest, and all about it beside it. An ended or cancelled Event
 * in front is alone, because its ticket can't be used.
 */
export function MyTickets({
  tab,
  event,
  orderId,
  onChoose,
}: {
  tab?: 'past'
  event?: string
  orderId?: string
  onChoose: (slug: string) => void
}) {
  const upcoming = useSuspenseInfiniteQuery(personalEventsQuery('upcoming'))
  const past = useSuspenseInfiniteQuery(personalEventsQuery('past'))
  const comingUp = upcoming.data.pages.flatMap((page) => page.items)
  const ended = past.data.pages.flatMap((page) => page.items)

  const linkedCode = event === undefined ? undefined : shortCodeOf(event)
  const linked = useTickets(linkedCode, orderId)
  const hasNoTickets =
    event !== undefined &&
    (!linkedCode || isCode(linked.error, 'NOT_FOUND') || linked.data?.item === null)
  const soonest = tab === 'past' ? undefined : comingUp.find(isLive)
  const frontCode = hasNoTickets || !linkedCode ? soonest?.shortCode : linkedCode
  const frontOrderId = frontCode === linkedCode ? orderId : undefined
  const { data: details, isError } = useTickets(frontCode, frontOrderId)
  const listed = [...comingUp, ...ended].find(({ shortCode }) => shortCode === frontCode)
  const front = details?.item ?? listed
  useRefreshLists(listed, details)

  if (linked.data?.checkout?.status === 'cancelled') {
    return <Navigate to="/events/$slug" params={{ slug: linked.data.event.slug }} replace />
  }

  const showsPast = front ? hasPassed(front.endsAt) : tab === 'past'
  const live = comingUp.filter((item) => isLive(item) && item.shortCode !== frontCode)
  const cancelled = comingUp.filter((item) => !isLive(item) && item.shortCode !== frontCode)
  return (
    // Clipped, because a ticket leaving the stack can reach past a phone's edge.
    <div className="overflow-x-clip">
      <main className="mx-auto w-full max-w-6xl px-5 pt-4 pb-14 wrap-anywhere sm:px-8 lg:pt-10">
        <Headline>{m.my_tickets_title()}</Headline>
        <Tabs past={showsPast} />
        {hasNoTickets ? (
          <p className="mb-6">
            {m.registration_empty()}{' '}
            {linked.data ? (
              <Link to="/events/$slug" params={{ slug: linked.data.event.slug }}>
                {m.registration_email_view()}
              </Link>
            ) : null}
          </p>
        ) : null}
        {front ? (
          <FrontEvent
            // A ticket that can't be used isn't in the stack.
            key={isLive(front) ? 'live' : front.shortCode}
            front={front}
            live={live}
            details={details}
            failed={isError}
            orderId={frontOrderId}
            onChoose={onChoose}
            upcoming={showsPast ? null : upcoming}
          >
            {showsPast ? null : <Cancelled items={cancelled} />}
          </FrontEvent>
        ) : showsPast ? null : (
          <div className="grid gap-9">
            {upcoming.hasNextPage ? null : (
              <p className="text-muted-foreground">{m.my_tickets_no_upcoming()}</p>
            )}
            <LoadMore query={upcoming} />
            <Cancelled items={cancelled} />
          </div>
        )}
        {showsPast ? (
          <section aria-label={m.my_tickets_past()} className={front ? 'mt-9 border-t pt-5' : ''}>
            {ended.length ? (
              <PersonalEvents items={ended} />
            ) : (
              <p className="text-muted-foreground">{m.my_tickets_no_past()}</p>
            )}
            <LoadMore query={past} />
          </section>
        ) : null}
        {upcoming.isError || past.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{m.auth_something_wrong()}</AlertDescription>
          </Alert>
        ) : null}
      </main>
    </div>
  )
}

/** Refetches the lists once the Event in front says something newer, such as a payment that went through. */
function useRefreshLists(
  listed: PersonalEvent | undefined,
  details: { item: PersonalEvent | null } | undefined,
) {
  const queryClient = useQueryClient()
  const before = listed?.status
  const now = details ? (details.item?.status ?? null) : undefined
  useEffect(() => {
    if (before === undefined || now === undefined || before === now) return
    void queryClient.invalidateQueries({ queryKey: personalEventsQuery('upcoming').queryKey })
  }, [queryClient, before, now])
}

function Tabs({ past }: { past: boolean }) {
  const tab =
    'flex-1 rounded-full px-4.5 whitespace-nowrap py-2 text-center text-sm font-semibold text-muted-foreground no-underline aria-[current=page]:bg-foreground aria-[current=page]:text-background'
  // Exact, or the router marks the first tab as current on both.
  const activeOptions = { exact: true }
  return (
    <nav
      aria-label={m.my_tickets_title()}
      className="mt-4 mb-5 flex gap-1 rounded-full bg-muted p-1 sm:mt-5 sm:w-fit lg:mb-9"
    >
      <Link
        to="/my-tickets"
        activeOptions={activeOptions}
        aria-current={past ? undefined : 'page'}
        className={tab}
      >
        {m.my_tickets_upcoming()}
      </Link>
      <Link
        to="/my-tickets"
        search={{ tab: 'past' }}
        activeOptions={activeOptions}
        aria-current={past ? 'page' : undefined}
        className={tab}
      >
        {m.my_tickets_past()}
      </Link>
    </nav>
  )
}

/**
 * The Event in front: its ticket on the stack, and all about it. Its QR codes are fetched only by
 * the browser and only here, so no server-rendered page holds one.
 */
function FrontEvent({
  front,
  live,
  details,
  failed,
  orderId,
  onChoose,
  upcoming,
  children,
}: {
  front: PersonalEvent
  /** The other Events with a ticket to use, soonest first. */
  live: PersonalEvent[]
  /** Undefined until they load. */
  details: TicketsPage | undefined
  failed: boolean
  orderId: string | undefined
  onChoose: (slug: string) => void
  /** Null on the past tab. */
  upcoming: Parameters<typeof LoadMore>[0]['query'] | null
  children: ReactNode
}) {
  const code = front.shortCode
  const usable = isLive(front)
  const items = (usable ? [...live, front] : [front])
    .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime())
    .map((item) => ({ ...item, id: item.shortCode }))
  const stack = useTicketStack(items, {
    front: code,
    onChoose: (id) => {
      const chosen = items.find((item) => item.id === id)
      if (chosen) onChoose(chosen.slug)
    },
  })
  const box = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<{ code: string; ticketId: string; turned: boolean } | null>(null)

  const atDoor =
    usable &&
    front.status !== 'pending' &&
    admitsCheckIns(
      { status: 'published', endsAt: front.endsAt, inPerson: front.venueName !== null },
      new Date(),
    )
  const codes = useQuery({
    ...ticketCodesQuery(code),
    enabled: atDoor,
    staleTime: 0,
    gcTime: 0,
  })
  const tokenOf = (ticket: YourTicket) =>
    atDoor && !ticket.cancelled
      ? codes.data?.find((seat) => seat.id === ticket.id)?.checkInToken
      : undefined
  const tickets = details?.tickets ?? []
  const withCode = tickets.filter(tokenOf)
  const viewed = view?.code === code ? view : null
  const shown =
    withCode.find(({ id }) => id === viewed?.ticketId) ??
    withCode.find(({ own }) => own) ??
    withCode[0]
  const token = shown && tokenOf(shown)
  const turned = !!token && !!viewed?.turned

  function show(ticket: YourTicket, turned = true) {
    setView({ code, ticketId: ticket.id, turned })
    // On a phone the ticket can be above the row that was pressed.
    box.current?.scrollIntoView({
      block: 'nearest',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }
  const turn = shown && (() => show(shown, !turned))

  const place = shown ? withCode.indexOf(shown) : 0
  const hint =
    withCode.length > 1
      ? m.my_tickets_swipe({ position: place + 1, total: withCode.length })
      : m.my_tickets_door()
  return (
    <div className="grid gap-x-15 gap-y-7 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <div className="mx-auto w-62.5 lg:w-full">
        <div ref={box} className="scroll-m-5">
          <TicketStack
            stack={stack}
            label={m.my_tickets_title()}
            nameOf={(item) => `${item.title}, ${formatInZone(item.startsAt, item.timeZone)}`}
            face={(item, isFront) => (
              <Ticket
                look={(isFront && viewed && shown?.look) || item.look}
                orgName={item.orgName}
                ticketType={(isFront && viewed && shown?.ticketType) || item.ticketType}
                startsAt={item.startsAt}
                timeZone={item.timeZone}
                bannerUrl={item.bannerUrl}
                stamp={stampOf(item)}
              />
            )}
            back={
              token ? (
                <TicketBack
                  look={shown.look}
                  title={front.title}
                  ticketType={shown.ticketType}
                  checkInToken={token}
                  label={m.registration_ticket_code_label({
                    ticket: tickets.indexOf(shown) + 1,
                    type: shown.ticketType,
                    holder: holderOf(shown),
                  })}
                  holder={holderOf(shown)}
                  hint={hint}
                />
              ) : null
            }
            turned={turned}
            onPress={turn}
            onSwipe={
              turned && withCode.length > 1
                ? (way) => {
                    const next = withCode.at((place + way) % withCode.length)
                    if (next) show(next)
                  }
                : undefined
            }
          />
        </div>
        <div className="mt-6 grid justify-items-center gap-3 text-center text-sm text-muted-foreground">
          <StackDots stack={stack} />
          <p>
            {[
              items.length > 1
                ? m.my_tickets_position({
                    position: items.findIndex(({ id }) => id === code) + 1,
                    total: `${items.length}${upcoming?.hasNextPage ? '+' : ''}`,
                  })
                : null,
              turn ? (turned ? m.my_tickets_press_front() : m.my_tickets_press_code()) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-6">
        <MyTicketDetails
          front={front}
          details={details}
          failed={failed}
          returning={orderId !== undefined}
          turnButton={
            atDoor && (codes.isPending || turn) ? (
              <Button size="lg" disabled={!turn} onClick={turn}>
                {turned
                  ? m.my_tickets_show_ticket()
                  : withCode.length > 1
                    ? m.my_tickets_show_codes()
                    : m.my_tickets_show_code()}
              </Button>
            ) : null
          }
        >
          {codes.isError && !codes.data ? (
            <Alert variant="destructive">
              <AlertDescription>
                <p>{m.my_tickets_codes_failed()}</p>
                <Button
                  variant="outline"
                  disabled={codes.isFetching}
                  onClick={() => void codes.refetch()}
                >
                  {m.my_tickets_try_again()}
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}
          <EventTickets
            key={code}
            tickets={tickets}
            code={code}
            orderId={orderId}
            canEdit={!hasPassed(front.endsAt)}
            atDoor={atDoor}
            withCode={withCode}
            shown={turned ? shown : null}
            onShow={(ticket) => show(ticket)}
          />
          {withCode.length ? (
            <p className="text-sm text-muted-foreground">{m.registration_ticket_codes_hint()}</p>
          ) : null}
        </MyTicketDetails>
        {upcoming && (live.length || upcoming.hasNextPage) ? (
          <section aria-labelledby="also" className="grid justify-items-start gap-3 border-t pt-5">
            <h2 id="also" className="text-sm font-semibold tracking-normal">
              {m.my_tickets_also()}
            </h2>
            <ul className="grid w-full gap-2">
              {live.map((item) => (
                <li key={item.shortCode}>
                  <Link
                    to="/my-tickets"
                    search={{ event: item.slug }}
                    replace
                    onClick={() => stack.pull(item.shortCode)}
                    className="flex items-center gap-3 rounded-md border bg-card px-3 py-2.5 text-sm no-underline"
                  >
                    <TicketSwatch look={item.look} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold">{item.title}</span>{' '}
                      <span className="block text-muted-foreground">
                        {formatInZone(item.startsAt, item.timeZone)}
                      </span>
                    </span>{' '}
                    <span className="shrink-0 text-muted-foreground">
                      {item.status === 'pending'
                        ? m.registration_payment_pending()
                        : countdown(item.startsAt, item.timeZone)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <LoadMore query={upcoming} />
          </section>
        ) : null}
        {children}
      </div>
    </div>
  )
}

function stampOf({ status }: PersonalEvent) {
  if (status === 'pending') return m.my_tickets_unpaid()
  return status === 'cancelled' || status === 'ticket_cancelled' ? m.my_tickets_cancelled() : null
}

/** Cancelled Events, and those where every ticket was cancelled. */
function Cancelled({ items }: { items: PersonalEvent[] }) {
  if (!items.length) return null
  return (
    <section aria-labelledby="cancelled" className="grid gap-2 border-t pt-5">
      <h2 id="cancelled" className="text-sm font-semibold tracking-normal">
        {m.my_tickets_cancelled()}
      </h2>
      <PersonalEvents items={items} />
    </section>
  )
}
