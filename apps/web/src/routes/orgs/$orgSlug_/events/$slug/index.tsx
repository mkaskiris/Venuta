import { createFileRoute } from '@tanstack/react-router'
import { shortCodeOf } from '@venuta/core/rules'
import {
  eventAttendanceQuery,
  eventQuery,
  eventRegistrationsQuery,
  performersQuery,
  sessionsQuery,
  ticketTypesQuery,
} from '#/modules/event/event.queries'
import { EventAttendance } from '#/modules/event/event-attendance'
import { EventSetup } from '#/modules/event/event-setup'
import { useEventWorkspace } from '#/modules/event/event-workspace'

/** An Event at a glance: what a Draft still needs, or who is coming. */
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
        queryClient.prefetchQuery(performersQuery(orgSlug, code)),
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
  return event.status === 'draft' ? <EventSetup /> : <EventAttendance />
}
