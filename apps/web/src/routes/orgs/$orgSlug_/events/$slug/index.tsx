import { createFileRoute } from '@tanstack/react-router'
import { shortCodeOf } from '@venuta/core/rules'
import { CalendarDays, MapPin, Video } from 'lucide-react'
import { StubPanel } from '#/components/ui/card'
import { PosterHeadline } from '#/components/ui/poster-headline'
import { StatusText } from '#/components/ui/status-text'
import {
  eventAttendanceQuery,
  eventQuery,
  eventRegistrationsQuery,
  sessionsQuery,
  speakersQuery,
  ticketTypesQuery,
} from '#/modules/event/event.queries'
import { EventAttendance } from '#/modules/event/event-attendance'
import { EventSetup } from '#/modules/event/event-setup'
import { useEventWorkspace } from '#/modules/event/event-workspace'
import { formatInZone } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'

/** An Event at a glance: its date, status, title, time and place, then what a Draft still needs or who is coming. */
export const Route = createFileRoute('/orgs/$orgSlug_/events/$slug/')({
  ssr: 'data-only',
  loader: async ({ context: { queryClient }, params: { orgSlug, slug }, parentMatchPromise }) => {
    const code = shortCodeOf(slug)
    if (!code) return
    // The workspace's loader has then cached the Event, or is redirecting a stale slug.
    await parentMatchPromise
    const event = queryClient.getQueryData(eventQuery(orgSlug, code).queryKey)
    if (event?.slug !== slug) return
    if (event.status === 'draft') {
      await Promise.all([
        queryClient.prefetchQuery(ticketTypesQuery(orgSlug, code)),
        queryClient.prefetchQuery(speakersQuery(orgSlug, code)),
        queryClient.prefetchQuery(sessionsQuery(orgSlug, code)),
      ])
    } else if (event.status === 'published') {
      await queryClient.prefetchQuery(eventAttendanceQuery(orgSlug, code))
    } else {
      await queryClient.prefetchInfiniteQuery(eventRegistrationsQuery(orgSlug, code))
    }
  },
  component: EventOverview,
})

function EventOverview() {
  const { event } = useEventWorkspace().writer
  const { location, timeZone } = event
  const start = new Date(event.startsAt)

  return (
    <div className="space-y-8">
      <div className="flex min-w-0 items-center gap-5">
        <div className="hidden w-28 shrink-0 sm:block" aria-hidden="true">
          <StubPanel>
            <span className="text-center font-display text-[27px] leading-[1.15] uppercase">
              {start.toLocaleDateString(getLocale(), { day: 'numeric', timeZone })}
              <br />
              {start.toLocaleDateString(getLocale(), { month: 'short', timeZone })}
            </span>
          </StubPanel>
        </div>
        <div className="min-w-0 space-y-2">
          <StatusText variant={event.status} />
          <PosterHeadline size="compact">{event.title}</PosterHeadline>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <time className="flex items-center gap-1.5" dateTime={start.toISOString()}>
              <CalendarDays aria-hidden className="size-4 shrink-0" />
              {formatInZone(event.startsAt, timeZone)}
            </time>
            <span className="flex items-center gap-1.5 wrap-anywhere">
              {location.kind === 'in_person' ? (
                <>
                  <MapPin aria-hidden className="size-4 shrink-0" />
                  {location.venueName}
                </>
              ) : (
                <>
                  <Video aria-hidden className="size-4 shrink-0" />
                  {m.events_location_online()}
                </>
              )}
            </span>
          </div>
        </div>
      </div>
      {event.status === 'draft' ? <EventSetup /> : <EventAttendance />}
    </div>
  )
}
