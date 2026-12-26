import { createFileRoute } from '@tanstack/react-router'
import { shortCodeOf } from '@venuta/core/rules'
import { DetailsClose } from '#/modules/event/details-close'
import { answerCountsQuery, questionsQuery } from '#/modules/event/event.queries'
import { useEventWorkspace } from '#/modules/event/event-workspace'
import { Questions } from '#/modules/event/questions'

/** What an Event asks about each ticket, which owners and admins change while it takes edits. */
export const Route = createFileRoute('/orgs/$orgSlug_/events/$slug/questions')({
  ssr: 'data-only',
  loader: async ({ context, params: { orgSlug, slug } }) => {
    const code = shortCodeOf(slug)
    // Never throws: the workspace's loader answers for a missing Event or a signed-out visitor.
    if (code)
      await Promise.all([
        context.queryClient.prefetchQuery(questionsQuery(orgSlug, code)),
        context.queryClient.prefetchQuery(answerCountsQuery(orgSlug, code)),
      ])
  },
  component: QuestionsSection,
})

function QuestionsSection() {
  const { writer, reloads, readOnly } = useEventWorkspace()
  return (
    <>
      <Questions orgSlug={writer.orgSlug} event={writer.event} readOnly={readOnly} />
      <DetailsClose key={reloads} writer={writer} readOnly={readOnly !== null} />
    </>
  )
}
