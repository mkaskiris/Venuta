import { type Admission, eventInput, type TicketLook } from '@venuta/core/rules'
import type { ReactNode } from 'react'
import { heldDate, readTime } from '#/lib/typed-date'
import type { EventFormValues, useEventForm } from '#/modules/event/event-form'
import { Ticket } from '#/modules/event/ticket'
import { instantOf } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'

function enteredTimes({ startDate, startTime, endDate, endTime, timeZone }: EventFormValues) {
  return {
    startsAt: enteredAt(startDate, startTime, timeZone),
    endsAt: enteredAt(endDate, endTime, timeZone),
    timeKnown: readTime(startTime) !== null,
  }
}

function enteredAt(date: string, time: string, timeZone: string) {
  // Noon stands in for the time, so that the date can show.
  const instant = heldDate(date) && instantOf(`${date}T${readTime(time) ?? '12:00'}`, timeZone)
  return eventInput.shape.startsAt.safeParse(instant).success ? instant : null
}

/** An EventForm beside the ticket its `draft` makes, which follows what is typed. */
export function BesideLiveTicket({
  draft: { form },
  orgName,
  ticketType,
  bannerUrl = null,
  children,
}: {
  draft: ReturnType<typeof useEventForm>
  orgName: string
  /** Undefined while it isn't loaded, which leaves the ticket out. */
  ticketType: { name: string; look: TicketLook; admits?: Admission } | undefined
  bannerUrl?: string | null
  children: ReactNode
}) {
  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_16rem] xl:gap-14">
      <div className="min-w-0 space-y-4">{children}</div>
      {ticketType ? (
        <div
          aria-hidden="true"
          data-slot="live-ticket"
          className="sticky top-6 hidden text-center lg:block"
        >
          <p className="mb-3 text-xs font-semibold text-muted-foreground">
            {m.events_live_ticket()}
          </p>
          <form.Subscribe selector={({ values }) => values}>
            {(values) => (
              <>
                <Ticket
                  {...enteredTimes(values)}
                  admits={ticketType.admits}
                  look={ticketType.look}
                  orgName={orgName}
                  ticketType={ticketType.name}
                  timeZone={values.timeZone}
                  bannerUrl={bannerUrl}
                />
                <p className="mt-6 line-clamp-3 font-bold wrap-anywhere">
                  {values.title.trim() || m.events_live_ticket_untitled()}
                </p>
                <p className="line-clamp-2 text-sm text-muted-foreground wrap-anywhere">
                  {values.locationKind === 'online'
                    ? m.events_location_online()
                    : values.venueName.trim() || m.events_live_ticket_no_venue()}
                </p>
              </>
            )}
          </form.Subscribe>
        </div>
      ) : null}
    </div>
  )
}
