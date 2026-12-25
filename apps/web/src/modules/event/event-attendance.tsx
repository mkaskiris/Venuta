import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { ScanLine } from 'lucide-react'
import type { ReactNode } from 'react'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { CapacityBar } from '#/components/ui/capacity-bar'
import { Card, CardContent, CardTitle } from '#/components/ui/card'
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
 * The registrations of a Published Event, against its capacity. An in-person one adds its check-in
 * counts, with Check in from publishing until the end, as the server admits it.
 */
function PublishedOverview() {
  const { orgSlug, event } = useEventWorkspace().writer
  const totals = useQuery({ ...eventAttendanceQuery(orgSlug, event.shortCode), ...livePolling })
  const canCheckIn = checkInOpen(event)
  const ended = hasEnded(event)

  return (
    <section className="space-y-3.5">
      <h2 className="sr-only">{m.events_registrations()}</h2>
      {totals.data ? (
        <dl className="grid grid-cols-2 gap-3.5 *:first:col-span-2 *:only:col-span-full sm:grid-cols-4">
          {/* Not the Event's registeredCount, which also holds seats still being paid for. */}
          <Count
            label={m.events_registered()}
            count={totals.data.active}
            capacity={event.capacity}
          />
          {event.location.kind === 'in_person' ? (
            <>
              <Count
                label={ended ? m.events_attended() : m.events_checked_in()}
                count={totals.data.checkedIn}
              />
              <Count
                label={ended ? m.events_not_checked_in() : m.events_still_expected()}
                count={totals.data.active - totals.data.checkedIn}
              />
            </>
          ) : null}
        </dl>
      ) : null}
      {totals.isError ? <LoadFailed /> : null}
      <AttendeesCard
        title={canCheckIn ? m.events_check_in_open() : m.attendees_title()}
        description={canCheckIn ? m.events_check_in_open_hint() : m.events_attendees_hint()}
      >
        {canCheckIn ? (
          <Button asChild>
            <SectionLink id="attendees" orgSlug={orgSlug} slug={event.slug}>
              <ScanLine aria-hidden />
              {m.events_check_in()}
            </SectionLink>
          </Button>
        ) : null}
      </AttendeesCard>
    </section>
  )
}

function CancelledOverview() {
  const { orgSlug, event } = useEventWorkspace().writer
  const registrations = useInfiniteQuery(eventRegistrationsQuery(orgSlug, event.shortCode))
  // Every page counts the whole Event.
  const needsRefundCount = registrations.data?.pages[0]?.needsRefundCount ?? 0

  return (
    <section className="space-y-3.5">
      {registrations.isError ? <LoadFailed /> : null}
      <AttendeesCard
        title={closedNotice(event)}
        description={
          needsRefundCount > 0 ? (
            <strong className="font-semibold text-foreground">
              {m.attendees_needs_refund_count({ count: needsRefundCount })}
            </strong>
          ) : (
            m.events_attendees_hint()
          )
        }
      />
    </section>
  )
}

function Count({
  label,
  count,
  capacity = null,
}: {
  label: string
  count: number
  capacity?: number | null
}) {
  return (
    <Card size="compact">
      <CardContent>
        <dt className="text-sm text-muted-foreground">{label}</dt>
        <dd className="text-3xl font-bold tracking-[-0.03em]">
          {count}
          {capacity === null ? null : (
            <>
              {' '}
              <span className="text-lg font-medium">{m.events_of_capacity({ capacity })}</span>
              <div className="mt-3">
                <CapacityBar taken={count} capacity={capacity} />
              </div>
            </>
          )}
        </dd>
      </CardContent>
    </Card>
  )
}

/** The way to the attendees, after `children`, the action that comes before it. */
function AttendeesCard({
  title,
  description,
  children,
}: {
  title: ReactNode
  description: ReactNode
  children?: ReactNode
}) {
  const { orgSlug, event } = useEventWorkspace().writer
  return (
    <Card size="compact">
      <CardContent className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="space-y-1">
          <CardTitle as="h2">{title}</CardTitle>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        <div className="flex shrink-0 gap-2 *:flex-1 sm:*:flex-none">
          {children}
          <Button asChild variant="outline">
            <SectionLink id="attendees" orgSlug={orgSlug} slug={event.slug}>
              {m.events_view_attendees()}
            </SectionLink>
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function LoadFailed() {
  return (
    <Alert variant="destructive">
      <AlertDescription>{m.auth_something_wrong()}</AlertDescription>
    </Alert>
  )
}
