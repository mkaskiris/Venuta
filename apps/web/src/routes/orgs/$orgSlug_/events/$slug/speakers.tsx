import { createFileRoute } from '@tanstack/react-router'
import { shortCodeOf } from '@venuta/core/rules'
import { speakersQuery } from '#/modules/event/event.queries'
import { useEventWorkspace } from '#/modules/event/event-workspace'
import { Speakers } from '#/modules/event/speakers'

/** An Event's Speakers, which owners and admins change while it takes edits. */
export const Route = createFileRoute('/orgs/$orgSlug_/events/$slug/speakers')({
  ssr: 'data-only',
  loader: async ({ context, params: { orgSlug, slug } }) => {
    const code = shortCodeOf(slug)
    // Never throws: the workspace's loader answers for a missing Event or a signed-out visitor.
    if (code) await context.queryClient.prefetchQuery(speakersQuery(orgSlug, code))
  },
  component: SpeakersSection,
})

function SpeakersSection() {
  const { writer, readOnly } = useEventWorkspace()
  return <Speakers orgSlug={writer.orgSlug} event={writer.event} readOnly={readOnly} />
}
