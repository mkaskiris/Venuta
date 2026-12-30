import { createFileRoute } from '@tanstack/react-router'
import { shortCodeOf } from '@venuta/core/rules'
import { AttendeeList } from '#/modules/event/attendee-list'
import { questionsQuery, sessionsQuery } from '#/modules/event/event.queries'
import { useEventWorkspace } from '#/modules/event/event-workspace'

/** An Event's attendees: every Member checks them in, owners and admins correct and cancel their Registrations. */
export const Route = createFileRoute('/orgs/$orgSlug_/events/$slug/attendees')({
  ssr: 'data-only',
  validateSearch: ({ unanswered }): { unanswered?: string } =>
    typeof unanswered === 'string' && unanswered ? { unanswered } : {},
  loader: async ({ context: { queryClient }, params: { orgSlug, slug } }) => {
    const code = shortCodeOf(slug)
    if (!code) return
    // Never throws: the workspace's loader answers for a missing Event or a signed-out visitor.
    await Promise.all([
      queryClient.prefetchQuery(questionsQuery(orgSlug, code)),
      queryClient.prefetchQuery(sessionsQuery(orgSlug, code)),
    ])
  },
  component: Attendees,
})

function Attendees() {
  const { writer, manager } = useEventWorkspace()
  const { unanswered } = Route.useSearch()
  return (
    <AttendeeList
      key={writer.event.id}
      orgSlug={writer.orgSlug}
      event={writer.event}
      canManage={manager}
      unanswered={unanswered}
    />
  )
}
