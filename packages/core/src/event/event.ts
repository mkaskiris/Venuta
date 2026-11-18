import { type Db, fail, ok, type Result } from '@venuta/db'
import * as events from '@venuta/db/event/event.repository'
import { findOrg } from '../organization/index.ts'
import type { PageInput } from '../page.ts'
import type { EventLocation, ValidEventInput } from './event-input.ts'
import { type StatusTarget, statusMove } from './event-status.ts'
import { eventSlug, newShortCode } from './short-code.ts'

/** Tries before giving up on a free short code; a collision is already rare. */
const shortCodeTries = 5

/** The Ticket Type every new Event gets. */
const generalAdmission = { name: 'General admission', priceCents: 0 }

/** `input` as the stored columns. */
function toValues({ location, capacity, ...rest }: ValidEventInput) {
  const values: events.EventValues = {
    ...rest,
    venueName: location.kind === 'in_person' ? location.venueName : null,
    venueAddress: location.kind === 'in_person' ? location.address : null,
    onlineUrl: location.kind === 'online' ? location.url : null,
  }
  return { values, capacity }
}

/** An Event as its manage page shows it. */
function toEvent({ venueName, venueAddress, onlineUrl, ...event }: events.EventDetails) {
  // The schema's CHECK guarantees exactly one of the two.
  const location: EventLocation = onlineUrl
    ? { kind: 'online', url: onlineUrl }
    : { kind: 'in_person', venueName: venueName ?? '', address: venueAddress ?? '' }
  return { ...event, location, slug: eventSlug(event.title, event.shortCode) }
}

export type Event = ReturnType<typeof toEvent>

/**
 * Creates a Draft Event in the Org with its one Ticket Type, "General
 * admission", free and holding the capacity. Callers check the Member may.
 */
export async function createEvent(db: Db, orgId: string, input: ValidEventInput): Promise<Event> {
  const { values, capacity } = toValues(input)
  for (let attempt = 0; attempt < shortCodeTries; attempt++) {
    const shortCode = newShortCode()
    const created = await events.insertWithTicketType(
      db,
      orgId,
      { ...values, id: crypto.randomUUID(), shortCode },
      { ...generalAdmission, id: crypto.randomUUID(), capacity },
    )
    if (created) return mustExist(await events.findByShortCode(db, orgId, shortCode), shortCode)
  }
  throw new Error(`No free Event short code after ${shortCodeTries} tries`)
}

/**
 * Changes the Org's Event with `shortCode` and its capacity, or returns
 * undefined when the Org has none. Callers check the Member may.
 */
export async function updateEvent(
  db: Db,
  orgId: string,
  shortCode: string,
  input: ValidEventInput,
): Promise<Event | undefined> {
  const { values, capacity } = toValues(input)
  if (!(await events.update(db, orgId, shortCode, values, capacity))) return undefined
  return mustExist(await events.findByShortCode(db, orgId, shortCode), shortCode)
}

/** The Org's Event with `shortCode`, or undefined when the Org has none. */
export async function findEvent(db: Db, orgId: string, shortCode: string) {
  const event = await events.findByShortCode(db, orgId, shortCode)
  return event && toEvent(event)
}

/**
 * Moves the Org's Event with `shortCode` to `to`, Draft to Published or back,
 * or returns undefined when the Org has none. Callers check the Member may.
 */
export async function changeEventStatus(
  db: Db,
  orgId: string,
  shortCode: string,
  to: StatusTarget,
): Promise<Result<Event, 'EVENT_STATUS_CONFLICT'> | undefined> {
  const current = await events.findByShortCode(db, orgId, shortCode)
  if (!current) return undefined
  const move = statusMove(current.status, to)
  if (!move.ok) return move
  // Conditional on the status just read, so a concurrent change fails instead of being overwritten.
  if (!(await events.updateStatus(db, orgId, shortCode, move.value.from, to))) {
    return fail('EVENT_STATUS_CONFLICT')
  }
  return ok(toEvent({ ...current, status: to }))
}

/**
 * The Published Event with `shortCode` as anyone may see it, or undefined.
 * It has no join link: only Members and registered attendees get that.
 */
export async function findPublishedEvent(db: Db, shortCode: string) {
  const row = await events.findPublishedByShortCode(db, shortCode)
  if (!row) return undefined
  const { venueName, venueAddress, organizationId, ...event } = row
  const org = await findOrg(db, organizationId)
  // The foreign key cascades, so an Event's Org always exists.
  if (!org) throw new Error(`Org ${organizationId} of Event ${shortCode} is missing`)
  // The schema's CHECK guarantees a venue or a join link; no venue means online.
  const location =
    venueName === null
      ? { kind: 'online' as const }
      : { kind: 'in_person' as const, venueName, address: venueAddress ?? '' }
  return {
    ...event,
    location,
    slug: eventSlug(event.title, event.shortCode),
    org: { name: org.name, slug: org.slug },
  }
}

export type PublishedEvent = NonNullable<Awaited<ReturnType<typeof findPublishedEvent>>>

/** The Org's Events, latest start first, a page at a time. */
export async function listEventsOfOrg(db: Db, orgId: string, page: PageInput) {
  const { items, nextCursor } = await events.listForOrg(db, orgId, page)
  return {
    items: items.map((event) => ({ ...event, slug: eventSlug(event.title, event.shortCode) })),
    nextCursor,
  }
}

function mustExist(event: events.EventDetails | undefined, shortCode: string) {
  if (!event) throw new Error(`Event ${shortCode} is missing`)
  return toEvent(event)
}
