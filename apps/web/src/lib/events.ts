import { paging } from '#/lib/paging'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/** The Org's Events, latest start first. */
export function orgEventsQuery(orgSlug: string) {
  return orpc.event.listOfOrg.infiniteOptions({
    input: (cursor: string | undefined) => ({ orgSlug, cursor }),
    ...paging,
  })
}

/** The Org's Event with short code `code`. */
export function eventQuery(orgSlug: string, code: string) {
  return orpc.event.get.queryOptions({ input: { orgSlug, code } })
}

/** What an Event's status is called on the page. */
export function statusLabel(status: 'draft' | 'published' | 'cancelled') {
  return {
    draft: m.events_status_draft(),
    published: m.events_status_published(),
    cancelled: m.events_status_cancelled(),
  }[status]
}
