import { createFileRoute } from '@tanstack/react-router'
import { shortCodeOf } from '@venuta/core/rules'
import { ticketTypesQuery } from '#/modules/event/event.queries'
import { useEventWorkspace } from '#/modules/event/event-workspace'
import { TicketTypes } from '#/modules/event/ticket-types'

/** An Event's Ticket Types, which owners and admins change while it takes edits. */
export const Route = createFileRoute('/orgs/$orgSlug_/events/$slug/tickets')({
  ssr: 'data-only',
  loader: async ({ context, params: { orgSlug, slug } }) => {
    const code = shortCodeOf(slug)
    // Never throws: the workspace's loader answers for a missing Event or a signed-out visitor.
    if (code) await context.queryClient.prefetchQuery(ticketTypesQuery(orgSlug, code))
  },
  component: Tickets,
})

function Tickets() {
  const { writer, readOnly } = useEventWorkspace()
  return <TicketTypes orgSlug={writer.orgSlug} event={writer.event} canManage={!readOnly} />
}
