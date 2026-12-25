import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { LoadMore } from '#/components/load-more'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '#/components/ui/dialog'
import { Headline } from '#/components/ui/headline'
import { personalEventsQuery } from '#/modules/event/event.queries'
import { EventTickets, type TicketsPage } from '#/modules/event/event-tickets'
import { MyTicketDetails } from '#/modules/event/my-ticket-details'
import { type PersonalEvent, PersonalEvents, stampOf } from '#/modules/event/personal-events'
import { StampedBack, Ticket } from '#/modules/event/ticket'
import { TicketStack, useTicketStack } from '#/modules/event/ticket-stack'
import { formatInZone } from '#/modules/event/wall-clock'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/**
 * The Person's collection: a ticket for each ended Event they held one for, latest first. Below it
 * are the ended Events with nothing to keep. The one with short code `code` is open over them.
 */
export function PastTickets({
  code,
  details,
  failed,
  onClose,
}: {
  code: string | undefined
  /** About the open Event. Undefined until they load. */
  details: TicketsPage | undefined
  failed: boolean
  onClose: () => void
}) {
  const collection = useInfiniteQuery(personalEventsQuery('collection'))
  const others = useInfiniteQuery(personalEventsQuery('otherPast'))
  const kept = collection.data?.pages.flatMap((page) => page.items) ?? []
  const rest = others.data?.pages.flatMap((page) => page.items) ?? []
  const open = details?.item ?? [...kept, ...rest].find(({ shortCode }) => shortCode === code)
  return (
    <div className="grid gap-9">
      <section aria-label={m.my_tickets_collection()} className="grid justify-items-start gap-6">
        {kept.length ? (
          <ul className="grid w-full grid-cols-2 gap-x-3.5 gap-y-6.5 sm:grid-cols-3 sm:gap-x-6 sm:gap-y-8.5 lg:grid-cols-4">
            {kept.map((item) => (
              <li key={item.shortCode} className="min-w-0">
                <Link
                  to="/my-tickets"
                  search={{ tab: 'past', event: item.slug }}
                  preload={false}
                  resetScroll={false}
                  className="grid gap-4 rounded-md no-underline"
                >
                  <span aria-hidden="true">
                    <Face item={item} />
                  </span>
                  <span className="text-sm">
                    <span className="block font-semibold">{item.title}</span>{' '}
                    <span className="block text-muted-foreground">{item.ticketType}</span>{' '}
                    <span className="sr-only">{formatInZone(item.startsAt, item.timeZone)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : collection.isSuccess ? (
          <p className="text-muted-foreground">{m.my_tickets_no_collection()}</p>
        ) : collection.isPending ? (
          <output className="block text-muted-foreground">{m.my_tickets_loading()}</output>
        ) : null}
        <LoadMore query={collection} />
      </section>
      {rest.length ? (
        <section
          aria-labelledby="other-past"
          className="grid justify-items-start gap-2 border-t pt-5"
        >
          <h2 id="other-past" className="text-sm font-semibold tracking-normal">
            {m.my_tickets_other_past()}
          </h2>
          <PersonalEvents items={rest} tab="past" />
          <LoadMore query={others} />
        </section>
      ) : null}
      {collection.isError || others.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{m.auth_something_wrong()}</AlertDescription>
        </Alert>
      ) : null}
      {open ? (
        <PastTicket
          key={open.shortCode}
          item={open}
          details={details}
          failed={failed}
          onClose={onClose}
        />
      ) : null}
    </div>
  )
}

function Face({ item }: { item: PersonalEvent }) {
  return (
    <Ticket
      look={item.look}
      orgName={item.orgName}
      ticketType={item.ticketType}
      startsAt={item.startsAt}
      timeZone={item.timeZone}
      bannerUrl={item.bannerUrl}
      stamp={stampOf(item)}
    />
  )
}

/** An ended Event's ticket, large, and all about it. Only one from the collection turns over. */
function PastTicket({
  item,
  details,
  failed,
  onClose,
}: {
  item: PersonalEvent
  details: TicketsPage | undefined
  failed: boolean
  onClose: () => void
}) {
  const [turned, setTurned] = useState(false)
  const opener = useRef<Element | null>(null)
  const stack = useTicketStack([{ ...item, id: item.shortCode }])
  const me = useQuery(orpc.me.queryOptions({ retry: false }))
  const turn = item.status === 'attending' ? () => setTurned(!turned) : undefined
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[95dvh] overflow-y-auto sm:max-w-3xl"
        onOpenAutoFocus={() => {
          opener.current = document.activeElement
        }}
        // Radix gives the focus back only to a trigger of its own, and a link opened this.
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          if (opener.current instanceof HTMLElement) opener.current.focus()
        }}
      >
        <div className="grid min-w-0 gap-x-10 gap-y-7 wrap-anywhere md:grid-cols-[17.5rem_minmax(0,1fr)]">
          <div className="mx-auto w-55 md:w-full">
            <TicketStack
              stack={stack}
              label={m.my_tickets_title()}
              nameOf={({ title }) => `${title}, ${formatInZone(item.startsAt, item.timeZone)}`}
              face={(ticket) => <Face item={ticket} />}
              back={
                turn ? (
                  <StampedBack
                    look={item.look}
                    title={item.title}
                    orgName={item.orgName}
                    ticketType={item.ticketType}
                    holder={me.data?.name ?? ''}
                  />
                ) : null
              }
              turned={turned}
              onPress={turn}
            />
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-6">
            <MyTicketDetails
              front={item}
              heading={
                <DialogTitle asChild>
                  <Headline as="h2" size="card">
                    {item.title}
                  </Headline>
                </DialogTitle>
              }
              details={details}
              failed={failed}
              returning={false}
              turnButton={
                turn ? (
                  <Button variant="outline" onClick={turn}>
                    {m.my_tickets_turn()}
                  </Button>
                ) : null
              }
            >
              <EventTickets
                tickets={details?.tickets ?? []}
                code={item.shortCode}
                orderId={undefined}
                canEdit={false}
                atDoor={false}
                withCode={[]}
                shown={null}
                onShow={() => {}}
              />
            </MyTicketDetails>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
