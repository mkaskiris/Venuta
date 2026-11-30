import { type QueryClient, useQuery } from '@tanstack/react-query'
import type { Event, TicketType } from '@venuta/core'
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

/** The Org's Stripe account as Stripe reports it now. */
export function paymentAccountQuery(orgSlug: string) {
  return orpc.paymentAccount.status.queryOptions({ input: { orgSlug } })
}

/**
 * The Org's Stripe account's default currency, uppercase, or null when none is
 * connected or Stripe can't say. Advice only, so a failed read shows nothing.
 */
export function useAccountCurrency(orgSlug: string): string | null {
  const { data } = useQuery({ ...paymentAccountQuery(orgSlug), retry: false })
  if (!data || !('defaultCurrency' in data)) return null
  return data.defaultCurrency?.toUpperCase() ?? null
}

/** The Registrations for the Org's Event with short code `code`, newest first. */
export function eventRegistrationsQuery(orgSlug: string, code: string) {
  return orpc.event.listRegistrations.infiniteOptions({
    input: (cursor: string | undefined) => ({ orgSlug, code, cursor }),
    ...paging,
  })
}

/** The Published Event with short code `code`, as its public page shows it to the viewer. */
export function publishedEventQuery(code: string) {
  return orpc.event.getPublished.queryOptions({ input: { code } })
}

/** The Events the signed-in Person is registered for that haven't ended. */
export function myEventsQuery() {
  return orpc.event.listMine.queryOptions()
}

/** Marks what a Registration change shows stale: the Event's public page and "Your Events". */
export function invalidateRegistration(queryClient: QueryClient, code: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: publishedEventQuery(code).queryKey }),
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

/** What an Event's status is called on the page. */
export function statusLabel(status: Event['status']) {
  return {
    draft: m.events_status_draft(),
    published: m.events_status_published(),
    cancelled: m.events_status_cancelled(),
  }[status]
}
