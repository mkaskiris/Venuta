import type { Db } from '@venuta/db'
import * as events from '@venuta/db/event/event.repository'
import type { PageInput } from '../page.ts'
import { type EventInput, type EventLocation, eventInput } from './event-input.ts'
import { eventSlug, newShortCode } from './short-code.ts'

/** Tries before giving up on a free short code; a collision is already rare. */
const shortCodeTries = 5

/** The Ticket Type every new Event gets. */
const generalAdmission = { name: 'General admission', priceCents: 0 }

/** Validates `input` (throws a ZodError if invalid) into the stored columns. */
function toValues(input: EventInput) {
  const { location, capacity, ...rest } = eventInput.parse(input)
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
export async function createEvent(db: Db, orgId: string, input: EventInput): Promise<Event> {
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
  input: EventInput,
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
