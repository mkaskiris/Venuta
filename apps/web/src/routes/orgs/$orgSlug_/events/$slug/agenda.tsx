import { createFileRoute } from '@tanstack/react-router'
import { shortCodeOf } from '@venuta/core/rules'
import { Agenda } from '#/modules/event/agenda'
import { performersQuery, sessionsQuery } from '#/modules/event/event.queries'
import { useEventWorkspace } from '#/modules/event/event-workspace'

/** An Event's agenda, which owners and admins change while it takes edits. */
export const Route = createFileRoute('/orgs/$orgSlug_/events/$slug/agenda')({
  ssr: 'data-only',
  loader: async ({ context: { queryClient }, params: { orgSlug, slug } }) => {
    const code = shortCodeOf(slug)
    if (!code) return
    // Never throws: the workspace's loader answers for a missing Event or a signed-out visitor.
    await Promise.all([
      queryClient.prefetchQuery(sessionsQuery(orgSlug, code)),
      queryClient.prefetchQuery(performersQuery(orgSlug, code)),
    ])
  },
  component: AgendaSection,
})

function AgendaSection() {
  const { writer, reloads, readOnly } = useEventWorkspace()
  return <Agenda writer={writer} reloads={reloads} readOnly={readOnly} />
}
