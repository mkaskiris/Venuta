import type { QueryClient } from '@tanstack/react-query'
import type { PromoCode, Question, Session, TicketType } from '@venuta/core'
import { type AttendanceFilter, byAgendaOrder } from '@venuta/core/rules'
import { paging, updateItems } from '#/lib/paging'
import { restartFetch } from '#/lib/restart-fetch'
import { type client, orpc } from '#/orpc/client'

/** An Event as its manage page gets it. */
export type Event = Awaited<ReturnType<typeof client.event.get>>

/** A Performer as their Event's workspace gets them. */
export type Performer = Awaited<ReturnType<typeof client.event.performers>>[number]

/** The Org's Events, latest start first. */
export function orgEventsQuery(orgSlug: string) {
  return orpc.event.listOfOrg.infiniteOptions({
    input: (cursor: string | undefined) => ({ orgSlug, cursor }),
    ...paging,
  })
}

/** The soonest upcoming Events of all the signed-in Person's Orgs, which home shows. */
export function eventsYouRunQuery() {
  return orpc.event.upcomingOfOrgs.queryOptions()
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
 * them stale: the Event's registered count and capacity, home, its promo codes, and its public page or preview.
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
  restartFetch(queryClient, ticketTypesQuery(orgSlug, code).queryKey)
  void queryClient.invalidateQueries({ queryKey: eventsYouRunQuery().queryKey })
  void queryClient.invalidateQueries({ queryKey: eventQuery(orgSlug, code).queryKey })
  void queryClient.invalidateQueries({ queryKey: promoCodesQuery(orgSlug, code).queryKey })
  void queryClient.invalidateQueries({ queryKey: publishedEventQuery(code).queryKey })
  void queryClient.invalidateQueries({ queryKey: draftPreviewQuery(orgSlug, code).queryKey })
}

/** The promo codes of the Org's Event with short code `code`, last created first. */
export function promoCodesQuery(orgSlug: string, code: string) {
  return orpc.event.promoCodes.infiniteOptions({
    input: (cursor: string | undefined) => ({ orgSlug, code, cursor }),
    ...paging,
  })
}

/** Caches the Event's promo codes after a change to one, and marks what visitors see of it stale. */
export function cachePromoCodes(
  queryClient: QueryClient,
  orgSlug: string,
  code: string,
  update: (promoCodes: PromoCode[]) => PromoCode[],
) {
  const { queryKey } = promoCodesQuery(orgSlug, code)
  queryClient.setQueryData(queryKey, (cached) => updateItems(cached, update))
  restartFetch(queryClient, queryKey)
  void queryClient.invalidateQueries({ queryKey: publishedEventQuery(code).queryKey })
}

/** The latest promo code `promoCodeId`, read with its whole list, or undefined once deleted. */
export async function reloadPromoCode(
  queryClient: QueryClient,
  orgSlug: string,
  code: string,
  promoCodeId: string,
) {
  const { pages } = await queryClient.fetchInfiniteQuery({
    ...promoCodesQuery(orgSlug, code),
    staleTime: 0,
  })
  return pages.flatMap(({ items }) => items).find(({ id }) => id === promoCodeId)
}

/** Caches a promo code just added to the Event, on top and once: a refetch may have brought it already. */
export function cacheAddedPromoCode(
  queryClient: QueryClient,
  orgSlug: string,
  code: string,
  added: PromoCode,
) {
  const { queryKey } = promoCodesQuery(orgSlug, code)
  queryClient.setQueryData(queryKey, (cached) => {
    if (!cached) return cached
    const [first, ...rest] = cached.pages
    if (!first) return cached
    const items = [added, ...first.items.filter(({ id }) => id !== added.id)]
    return { ...cached, pages: [{ ...first, items }, ...rest] }
  })
  restartFetch(queryClient, queryKey)
}

/** The questions the Org's Event with short code `code` asks, in order. */
export function questionsQuery(orgSlug: string, code: string) {
  return orpc.event.questions.queryOptions({ input: { orgSlug, code } })
}

export function answerCountsQuery(orgSlug: string, code: string) {
  return orpc.event.answerCounts.queryOptions({ input: { orgSlug, code } })
}

/** Caches the Event's questions after a write to one, and marks the counts and public pages stale. */
export function cacheQuestions(
  queryClient: QueryClient,
  orgSlug: string,
  code: string,
  update: (questions: Question[]) => Question[],
) {
  queryClient.setQueryData(questionsQuery(orgSlug, code).queryKey, (cached) =>
    cached ? update(cached) : cached,
  )
  restartFetch(queryClient, questionsQuery(orgSlug, code).queryKey)
  void queryClient.invalidateQueries({ queryKey: answerCountsQuery(orgSlug, code).queryKey })
  invalidatePublicPages(queryClient, orgSlug, code)
}

/** The Performers of the Org's Event with short code `code`, in the order its public page lists them. */
export function performersQuery(orgSlug: string, code: string) {
  return orpc.event.performers.queryOptions({ input: { orgSlug, code } })
}

/** The Performers to offer for a name. Not cached past its use: one added or removed since changes them. */
export function performerMatchesQuery(orgSlug: string, code: string, search: string) {
  return orpc.event.performerMatches.infiniteOptions({
    input: (cursor: string | undefined) => ({ orgSlug, code, search, cursor }),
    ...paging,
    gcTime: 0,
    staleTime: 0,
  })
}

/** Caches the Event's Performers after a write to one, and marks its Sessions, public pages and preview stale. */
export function cachePerformers(
  queryClient: QueryClient,
  orgSlug: string,
  code: string,
  update: (performers: Performer[]) => Performer[],
) {
  queryClient.setQueryData(performersQuery(orgSlug, code).queryKey, (cached) =>
    cached ? update(cached) : cached,
  )
  restartFetch(queryClient, performersQuery(orgSlug, code).queryKey)
  void queryClient.invalidateQueries({ queryKey: sessionsQuery(orgSlug, code).queryKey })
  invalidatePublicPages(queryClient, orgSlug, code)
}

/** The Sessions of the Org's Event with short code `code`, in agenda order. */
export function sessionsQuery(orgSlug: string, code: string) {
  return orpc.event.sessions.queryOptions({ input: { orgSlug, code } })
}

/** Caches the Event's Sessions after a write to one, back in agenda order, and marks what visitors and ticket holders see stale. */
export function cacheSessions(
  queryClient: QueryClient,
  orgSlug: string,
  code: string,
  update: (sessions: Session[]) => Session[],
) {
  queryClient.setQueryData(sessionsQuery(orgSlug, code).queryKey, (cached) =>
    cached ? [...update(cached)].sort(byAgendaOrder) : cached,
  )
  restartFetch(queryClient, sessionsQuery(orgSlug, code).queryKey)
  invalidatePublicPages(queryClient, orgSlug, code)
  invalidateSales(queryClient, orgSlug, code)
  void queryClient.invalidateQueries({ queryKey: orpc.event.getTickets.key({ input: { code } }) })
  void queryClient.invalidateQueries({ queryKey: orpc.event.listPersonal.key() })
}

/** Marks the organizer's Ticket Types stale: whether one can be bought depends on the Event's times and agenda. */
function invalidateSales(queryClient: QueryClient, orgSlug: string, code: string) {
  void queryClient.invalidateQueries({ queryKey: ticketTypesQuery(orgSlug, code).queryKey })
}

/**
 * The Registrations for the Org's Event with short code `code`, newest first, those whose
 * Attendee or Buyer matches `search` when it isn't blank, and with `attendance` only the
 * active seats checked in or not. `unanswered` is the question they left without an answer.
 * With `sessionId`, those with a place in that Session, and `attendance` is about them there.
 */
export function eventRegistrationsQuery(
  orgSlug: string,
  code: string,
  {
    search = '',
    attendance,
    unanswered,
    sessionId,
  }: {
    search?: string
    attendance?: AttendanceFilter | undefined
    unanswered?: string | undefined
    sessionId?: string | undefined
  } = {},
) {
  return orpc.event.listRegistrations.infiniteOptions({
    input: (cursor: string | undefined) => ({
      orgSlug,
      code,
      search: search.trim(),
      ...(attendance ? { attendance } : {}),
      ...(unanswered ? { unanswered } : {}),
      ...(sessionId ? { sessionId } : {}),
      cursor,
    }),
    ...paging,
  })
}

/** The details of the ticket `registrationId`. Not cached past their use: the answers are sensitive. */
export function ticketDetailsQuery(orgSlug: string, code: string, registrationId: string) {
  return orpc.event.ticketDetails.queryOptions({
    input: { orgSlug, code, registrationId },
    gcTime: 0,
    staleTime: 0,
  })
}

/** The Sessions a holder can choose for their ticket. Not cached past their use: places go quickly. */
export function sessionChoicesQuery(code: string, registrationId: string) {
  return orpc.event.sessionChoices.queryOptions({
    input: { code, registrationId },
    gcTime: 0,
    staleTime: 0,
  })
}

/** The same for a Member, of any active ticket of the Org's Event. */
export function attendeeSessionsQuery(orgSlug: string, code: string, registrationId: string) {
  return orpc.event.attendeeSessions.queryOptions({
    input: { orgSlug, code, registrationId },
    gcTime: 0,
    staleTime: 0,
  })
}

/** How often a page showing seats rechecks those another Member changed; TanStack Query skips hidden tabs. */
export const livePolling = { refetchInterval: 5_000 }

/** How many of the Org's Event's active seats are checked in, out of all of them. */
export function eventAttendanceQuery(orgSlug: string, code: string) {
  return orpc.event.attendance.queryOptions({ input: { orgSlug, code } })
}

/** Marks what the Event's workspace counts from its Registrations stale: answers, who chose each Session and what its promo codes sold. */
function invalidateSeatCounts(queryClient: QueryClient, code: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: orpc.event.answerCounts.key({ input: { code } }) }),
    queryClient.invalidateQueries({ queryKey: orpc.event.sessions.key({ input: { code } }) }),
    queryClient.invalidateQueries({ queryKey: orpc.event.promoCodes.key({ input: { code } }) }),
  ])
}

/** Marks what shows the Event's seats stale, under every search and filter: its attendee list, attendance and seat counts. */
export function invalidateEventSeats(queryClient: QueryClient, orgSlug: string, code: string) {
  return Promise.all([
    queryClient.invalidateQueries({
      queryKey: orpc.event.listRegistrations.key({ input: { orgSlug, code } }),
    }),
    queryClient.invalidateQueries({ queryKey: eventAttendanceQuery(orgSlug, code).queryKey }),
    invalidateSeatCounts(queryClient, code),
  ])
}

/** Refreshes what a change to one of the Event's seats shows, even after a refusal. */
export function refreshSeats(queryClient: QueryClient, orgSlug: string, code: string) {
  return Promise.all([
    invalidateEventSeats(queryClient, orgSlug, code),
    queryClient.invalidateQueries({ queryKey: eventQuery(orgSlug, code).queryKey }),
    queryClient.invalidateQueries({ queryKey: eventsYouRunQuery().queryKey }),
  ])
}

/** The Published Event as the viewer sees it. The key without `promoCode` also matches those with one. */
export function publishedEventQuery(code: string, promoCode?: string) {
  return orpc.event.getPublished.queryOptions({
    input: { code, ...(promoCode === undefined ? {} : { promoCode }) },
  })
}

/** The Performer `performerId` of the Published Event with short code `code`, as their public page shows them. */
export function publishedPerformerQuery(code: string, performerId: string) {
  return orpc.event.getPublishedPerformer.queryOptions({ input: { code, performerId } })
}

/** Marks every cached public Performer page stale: each also lists the Org's other Events. */
function invalidatePublishedPerformers(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: orpc.event.getPublishedPerformer.key() })
}

/** Marks what visitors see of the Event stale: its public page, its Draft preview and Performer pages. */
function invalidatePublicPages(queryClient: QueryClient, orgSlug: string, code: string) {
  void invalidatePublishedPerformers(queryClient)
  void queryClient.invalidateQueries({ queryKey: publishedEventQuery(code).queryKey })
  void queryClient.invalidateQueries({ queryKey: draftPreviewQuery(orgSlug, code).queryKey })
}

/** The Org's Draft with short code `code`, as its public page will show it. */
export function draftPreviewQuery(orgSlug: string, code: string) {
  return orpc.event.preview.queryOptions({ input: { orgSlug, code } })
}

export function personalEventsQuery(section: 'upcoming' | 'collection' | 'otherPast') {
  return orpc.event.listPersonal.infiniteOptions({
    input: (cursor: string | undefined) => ({ section, cursor }),
    ...paging,
    retry: false,
  })
}

export function ticketsQuery(code: string, orderId?: string) {
  return orpc.event.getTickets.queryOptions({ input: { code, orderId } })
}

/** The QR codes the signed-in Person may show at the door of the Event with short code `code`. */
export function ticketCodesQuery(code: string) {
  return orpc.event.ticketCodes.queryOptions({ input: { code } })
}

/**
 * Marks what a Registration change shows stale: the Event's public page, its tickets, codes for the
 * door, its seat counts, My tickets and home.
 */
export function invalidateRegistration(queryClient: QueryClient, code: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: publishedEventQuery(code).queryKey }),
    queryClient.invalidateQueries({ queryKey: orpc.event.getTickets.key({ input: { code } }) }),
    queryClient.invalidateQueries({ queryKey: ticketCodesQuery(code).queryKey }),
    invalidateSeatCounts(queryClient, code),
    queryClient.invalidateQueries({ queryKey: eventsYouRunQuery().queryKey }),
    queryClient.invalidateQueries({ queryKey: orpc.event.listPersonal.key() }),
  ])
}

/** Caches a just-saved Event, so its manage page shows it without a refetch, and marks its public pages, preview, tickets and the lists it is on stale. */
export function cacheEvent(queryClient: QueryClient, orgSlug: string, event: Event) {
  queryClient.setQueryData(eventQuery(orgSlug, event.shortCode).queryKey, event)
  restartFetch(queryClient, eventQuery(orgSlug, event.shortCode).queryKey)
  void queryClient.invalidateQueries({ queryKey: orgEventsQuery(orgSlug).queryKey })
  void queryClient.invalidateQueries({ queryKey: eventsYouRunQuery().queryKey })
  invalidatePublicPages(queryClient, orgSlug, event.shortCode)
  invalidateSales(queryClient, orgSlug, event.shortCode)
  void queryClient.invalidateQueries({
    queryKey: orpc.event.getTickets.key({ input: { code: event.shortCode } }),
  })
  void queryClient.invalidateQueries({ queryKey: orpc.event.listPersonal.key() })
}

/** Marks every cached public Event page, Performer page and preview stale: they show their Org's name and logo, and a Member the join link. */
export function invalidatePublishedEvents(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: orpc.event.getPublished.key() }),
    queryClient.invalidateQueries({ queryKey: orpc.event.preview.key() }),
    invalidatePublishedPerformers(queryClient),
  ])
}
