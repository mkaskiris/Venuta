import type { QueryClient } from '@tanstack/react-query'
import type { Event } from '@venuta/core'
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

/** The Published Event with short code `code`, as its public page shows it to the viewer. */
export function publishedEventQuery(code: string) {
  return orpc.event.getPublished.queryOptions({ input: { code } })
}

/** Caches a just-saved Event, so its manage page shows it without a refetch, and marks the list stale. */
export function cacheEvent(queryClient: QueryClient, orgSlug: string, event: Event) {
  queryClient.setQueryData(eventQuery(orgSlug, event.shortCode).queryKey, event)
  void queryClient.invalidateQueries({ queryKey: orgEventsQuery(orgSlug).queryKey })
}

/** What an Event's status is called on the page. */
export function statusLabel(status: Event['status']) {
  return {
    draft: m.events_status_draft(),
    published: m.events_status_published(),
    cancelled: m.events_status_cancelled(),
  }[status]
}
