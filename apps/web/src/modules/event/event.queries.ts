import type { QueryClient } from '@tanstack/react-query'
import type { Event, TicketType } from '@venuta/core'
import { paging } from '#/lib/paging'
import { orpc } from '#/orpc/client'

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

/** The Ticket Types of the Org's Event with short code `code`, first created first. */
export function ticketTypesQuery(orgSlug: string, code: string) {
  return orpc.event.ticketTypes.queryOptions({ input: { orgSlug, code } })
}

/**
 * Caches the Event's Ticket Types after a write to one, and marks what shows
 * them stale: the Event's registered count and capacity, and its public page.
 */
export function cacheTicketTypes(
  queryClient: QueryClient,
  orgSlug: string,
  code: string,
  update: (ticketTypes: TicketType[]) => TicketType[],
) {
  queryClient.setQueryData(ticketTypesQuery(orgSlug, code).queryKey, (cached) =>
    cached ? update(cached) : cached,
  )
  void queryClient.invalidateQueries({ queryKey: eventQuery(orgSlug, code).queryKey })
  void queryClient.invalidateQueries({ queryKey: publishedEventQuery(code).queryKey })
}

/**
 * The Registrations for the Org's Event with short code `code`, newest first, those whose
 * Attendee or Buyer matches `search` when it isn't blank.
 */
export function eventRegistrationsQuery(orgSlug: string, code: string, search = '') {
  return orpc.event.listRegistrations.infiniteOptions({
    input: (cursor: string | undefined) => ({ orgSlug, code, search: search.trim(), cursor }),
    ...paging,
  })
}

/** Matches the Event's Registrations under every search, to mark them all stale. */
export function eventRegistrationsKey(orgSlug: string, code: string) {
  return orpc.event.listRegistrations.key({ input: { orgSlug, code } })
}

/** The Published Event with short code `code`, as its public page shows it to the viewer. */
export function publishedEventQuery(code: string) {
  return orpc.event.getPublished.queryOptions({ input: { code } })
}

/** The Events the signed-in Person is registered for that haven't ended. */
export function myEventsQuery() {
  return orpc.event.listMine.queryOptions()
}

/** The QR codes the signed-in Person may show at the door of the Event with short code `code`. */
export function ticketCodesQuery(code: string) {
  return orpc.event.ticketCodes.queryOptions({ input: { code } })
}

/**
 * Marks what a Registration change shows stale: the Event's public page, its codes for the
 * door and "Your Events".
 */
export function invalidateRegistration(queryClient: QueryClient, code: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: publishedEventQuery(code).queryKey }),
    queryClient.invalidateQueries({ queryKey: ticketCodesQuery(code).queryKey }),
    queryClient.invalidateQueries({ queryKey: myEventsQuery().queryKey }),
  ])
}

/** Caches a just-saved Event, so its manage page shows it without a refetch, and marks the list and public page stale. */
export function cacheEvent(queryClient: QueryClient, orgSlug: string, event: Event) {
  queryClient.setQueryData(eventQuery(orgSlug, event.shortCode).queryKey, event)
  void queryClient.invalidateQueries({ queryKey: orgEventsQuery(orgSlug).queryKey })
  void queryClient.invalidateQueries({ queryKey: publishedEventQuery(event.shortCode).queryKey })
}

/** Marks every cached public Event page stale: they show their Org's name, and a Member the join link. */
export function invalidatePublishedEvents(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: orpc.event.getPublished.key() })
}
