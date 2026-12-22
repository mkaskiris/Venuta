import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { m } from '#/paraglide/messages'
import { eventAttendanceQuery, eventRegistrationsQuery, livePolling } from './event.queries'
import { SectionLink } from './event-sections'
import { useEventWorkspace } from './event-workspace'
import { checkInOpen, closedNotice, hasEnded } from './event-writer'

/** Who is coming to, is at or came to a Published Event, or what a Cancelled one still owes. */
export function EventAttendance() {
  const { event } = useEventWorkspace().writer
  return event.status === 'cancelled' ? <CancelledOverview /> : <PublishedOverview />
}

/**
 * The registrations of a Published Event, against its capacity until it ends. An in-person one
 * adds its check-in counts, with Check in from publishing until the end, as the server admits it.
 */
function PublishedOverview() {
  const { orgSlug, event } = useEventWorkspace().writer
  const totals = useQuery({ ...eventAttendanceQuery(orgSlug, event.shortCode), ...livePolling })
  const canCheckIn = checkInOpen(event)
  const ended = hasEnded(event)

  return (
    <section className="space-y-4">
      <h2 className="text-2xl">{m.events_registrations()}</h2>
      {totals.data ? (
        <dl className="flex flex-wrap gap-x-12 gap-y-4">
          {/* Not the Event's registeredCount, which also holds seats still being paid for. */}
          <Count label={m.events_registered()}>
            {ended || event.capacity === null
              ? totals.data.active
              : m.events_registered_of({
                  registered: totals.data.active,
                  capacity: event.capacity,
                })}
          </Count>
          {event.location.kind === 'in_person' ? (
            <>
              <Count label={ended ? m.events_attended() : m.events_checked_in()}>
                {totals.data.checkedIn}
              </Count>
              <Count label={ended ? m.events_not_checked_in() : m.events_still_expected()}>
                {totals.data.active - totals.data.checkedIn}
              </Count>
            </>
          ) : null}
        </dl>
      ) : null}
      {totals.isError ? <LoadFailed /> : null}
      <div className="flex flex-wrap gap-2">
        {canCheckIn ? <AttendeesButton>{m.events_check_in()}</AttendeesButton> : null}
        <AttendeesButton variant="outline">{m.events_view_attendees()}</AttendeesButton>
      </div>
    </section>
  )
}

function CancelledOverview() {
  const { orgSlug, event } = useEventWorkspace().writer
  const registrations = useInfiniteQuery({
    ...eventRegistrationsQuery(orgSlug, event.shortCode),
    ...livePolling,
  })
  // Every page counts the whole Event.
  const needsRefundCount = registrations.data?.pages[0]?.needsRefundCount ?? 0

  return (
    <section className="space-y-4">
      <p>{closedNotice(event)}</p>
      {needsRefundCount > 0 ? (
        <p className="font-semibold">
          {m.attendees_needs_refund_count({ count: needsRefundCount })}
        </p>
      ) : null}
      {registrations.isError ? <LoadFailed /> : null}
      <AttendeesButton variant="outline">{m.events_view_attendees()}</AttendeesButton>
    </section>
  )
}

function Count({ label, children }: { label: string; children: string | number }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="font-display text-4xl">{children}</dd>
    </div>
  )
}

function AttendeesButton({
  variant = 'default',
  children,
}: {
  variant?: 'default' | 'outline'
  children: string
}) {
  const { orgSlug, event } = useEventWorkspace().writer
  return (
    <Button asChild variant={variant}>
      <SectionLink id="attendees" orgSlug={orgSlug} slug={event.slug}>
        {children}
      </SectionLink>
    </Button>
  )
}

function LoadFailed() {
  return (
    <Alert variant="destructive">
      <AlertDescription>{m.auth_something_wrong()}</AlertDescription>
    </Alert>
  )
}
