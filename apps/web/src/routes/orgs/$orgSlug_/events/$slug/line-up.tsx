import { createFileRoute } from '@tanstack/react-router'
import { shortCodeOf } from '@venuta/core/rules'
import { performersQuery, sessionsQuery } from '#/modules/event/event.queries'
import { useEventWorkspace } from '#/modules/event/event-workspace'
import { Performers } from '#/modules/event/performers'

/** An Event's Performers, which owners and admins change while it takes edits. */
export const Route = createFileRoute('/orgs/$orgSlug_/events/$slug/line-up')({
  ssr: 'data-only',
  loader: async ({ context: { queryClient }, params: { orgSlug, slug } }) => {
    const code = shortCodeOf(slug)
    if (!code) return
    // Never throws: the workspace's loader answers for a missing Event or a signed-out visitor.
    await Promise.all([
      queryClient.prefetchQuery(performersQuery(orgSlug, code)),
      queryClient.prefetchQuery(sessionsQuery(orgSlug, code)),
    ])
  },
  component: PerformersSection,
})

function PerformersSection() {
  const { writer, readOnly } = useEventWorkspace()
  return <Performers orgSlug={writer.orgSlug} event={writer.event} readOnly={readOnly} />
}
