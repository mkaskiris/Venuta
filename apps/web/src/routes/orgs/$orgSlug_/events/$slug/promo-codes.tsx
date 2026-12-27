import { createFileRoute } from '@tanstack/react-router'
import { shortCodeOf } from '@venuta/core/rules'
import { promoCodesQuery, ticketTypesQuery } from '#/modules/event/event.queries'
import { useEventWorkspace } from '#/modules/event/event-workspace'
import { PromoCodes } from '#/modules/event/promo-codes'

/** An Event's promo codes, which owners and admins add and change while it takes edits. */
export const Route = createFileRoute('/orgs/$orgSlug_/events/$slug/promo-codes')({
  ssr: 'data-only',
  loader: async ({ context, params: { orgSlug, slug } }) => {
    const code = shortCodeOf(slug)
    // Never throws: the workspace's loader answers for a missing Event or a signed-out visitor.
    if (code)
      await Promise.all([
        context.queryClient.prefetchInfiniteQuery(promoCodesQuery(orgSlug, code)),
        // The form for a new code lists them.
        context.queryClient.prefetchQuery(ticketTypesQuery(orgSlug, code)),
      ])
  },
  component: PromoCodesSection,
})

function PromoCodesSection() {
  const { writer, readOnly } = useEventWorkspace()
  return <PromoCodes orgSlug={writer.orgSlug} event={writer.event} readOnly={readOnly} />
}
