import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { shortCodeOf } from '@venuta/core/rules'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Card, CardContent } from '#/components/ui/card'
import { AttendeeList } from '#/modules/event/attendee-list'
import { questionsQuery, sessionsQuery } from '#/modules/event/event.queries'
import { SectionLink } from '#/modules/event/event-sections'
import { useEventWorkspace } from '#/modules/event/event-workspace'
import { m } from '#/paraglide/messages'

/** An Event's attendees: every Member checks them in, owners and admins correct and cancel their Registrations. */
export const Route = createFileRoute('/orgs/$orgSlug_/events/$slug/attendees')({
  ssr: 'data-only',
  validateSearch: ({ unanswered, session }): { unanswered?: string; session?: string } => ({
    ...(typeof unanswered === 'string' && unanswered ? { unanswered } : {}),
    ...(typeof session === 'string' && session ? { session } : {}),
  }),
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
  const { orgSlug, event } = writer
  const { unanswered, session: sessionId } = Route.useSearch()
  const sessions = useQuery({ ...sessionsQuery(orgSlug, event.shortCode), enabled: !!sessionId })
  const session = sessions.data?.find(({ id }) => id === sessionId)
  // Never everyone's list instead: its buttons check people in at the entrance.
  if (sessionId && !session)
    return (
      <Card size="compact">
        <CardContent className="space-y-3">
          {sessions.data ? (
            <p>{m.attendees_session_gone()}</p>
          ) : sessions.isError ? (
            <Alert variant="destructive">
              <AlertDescription>{m.auth_something_wrong()}</AlertDescription>
            </Alert>
          ) : (
            <p>{m.load_more_loading()}</p>
          )}
          <SectionLink id="attendees" orgSlug={orgSlug} slug={event.slug} className="underline">
            {m.attendees_show_everyone()}
          </SectionLink>
        </CardContent>
      </Card>
    )
  return (
    <AttendeeList
      key={event.id}
      orgSlug={orgSlug}
      event={event}
      canManage={manager}
      unanswered={unanswered}
      session={session}
    />
  )
}
