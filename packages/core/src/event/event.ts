import { type Db, fail, ok, type Result } from '@venuta/db'
import * as events from '@venuta/db/event/event.repository'
import { hasPaid, listOfPublished } from '@venuta/db/event/ticket-type.repository'
import { findPersonsAsShown } from '../identity/index.ts'
import { findOrg } from '../organization/index.ts'
import type { PageInput } from '../page.ts'
import type { Payments } from '../payments/payments.ts'
import { currency } from './currency.ts'
import { changeOf, type EventChange } from './event-change.ts'
import type { EventLocation, ValidEventInput } from './event-input.ts'
import { type StatusTarget, statusBefore } from './event-status.ts'
import { accountCurrency, canTakePayments } from './payment-account.ts'
import { eventSlug, newShortCode } from './short-code.ts'

/** Tries before giving up on a free short code; a collision is already rare. */
const shortCodeTries = 5

/** The Ticket Type every new Event gets. */
const generalAdmission = { name: 'General admission', priceCents: 0 }

/** `input` as the stored columns; a missing currency leaves the stored one. */
function toValues({ location, ...rest }: ValidEventInput): events.EventChanges {
  return {
    ...rest,
    venueName: location.kind === 'in_person' ? location.venueName : null,
    venueAddress: location.kind === 'in_person' ? location.address : null,
    onlineUrl: location.kind === 'online' ? location.url : null,
  }
}

function hasEnded(event: Pick<events.EventDetails, 'endsAt'>, now: Date) {
  return event.endsAt <= now
}

/**
 * Why the Event takes no edits, to it or its Ticket Types, at `now`: it is
 * Cancelled, or Published and ended. Undefined when it takes them.
 */
export function closedToEdits(
  event: Pick<events.EventDetails, 'status' | 'endsAt'>,
  now: Date,
): 'EVENT_CANCELLED' | 'EVENT_ENDED' | undefined {
  if (event.status === 'cancelled') return 'EVENT_CANCELLED'
  if (event.status === 'published' && hasEnded(event, now)) return 'EVENT_ENDED'
  return undefined
}

/** Where the stored Event happens. */
function locationOf({
  venueName,
  venueAddress,
  onlineUrl,
}: Pick<events.EventDetails, 'venueName' | 'venueAddress' | 'onlineUrl'>): EventLocation {
  // The schema's CHECK guarantees exactly one of the two.
  return onlineUrl
    ? { kind: 'online', url: onlineUrl }
    : { kind: 'in_person', venueName: venueName ?? '', address: venueAddress ?? '' }
}

type StoredEvent = Pick<
  events.EventDetails,
  'title' | 'shortCode' | 'venueName' | 'venueAddress' | 'onlineUrl'
>

/** A stored Event with its location and slug, as the manage page and confirmation email show it. */
export function toEvent<TEvent extends StoredEvent>({
  venueName,
  venueAddress,
  onlineUrl,
  ...event
}: TEvent) {
  const location = locationOf({ venueName, venueAddress, onlineUrl })
  return { ...event, location, slug: eventSlug(event.title, event.shortCode) }
}

/** A stored Event as the manage page shows it, its currency narrowed to the list. */
function toManagedEvent(stored: events.EventDetails) {
  return { ...toEvent(stored), currency: currency.parse(stored.currency) }
}

export type Event = ReturnType<typeof toManagedEvent>

/**
 * Creates a Draft Event in the Org with one free Ticket Type with no limit,
 * "General admission". Its currency is `input`'s, else the Org's Stripe
 * account's. Callers check the Member may.
 */
export async function createEvent(
  db: Db,
  payments: Payments,
  orgId: string,
  input: ValidEventInput,
): Promise<Event> {
  const values = {
    ...toValues(input),
    currency: input.currency ?? (await accountCurrency(db, payments, orgId)),
  }
  for (let attempt = 0; attempt < shortCodeTries; attempt++) {
    const shortCode = newShortCode()
    const created = await events.insertWithTicketType(
      db,
      orgId,
      { ...values, id: crypto.randomUUID(), shortCode },
      { ...generalAdmission, id: crypto.randomUUID() },
    )
    if (created) return toManagedEvent(created)
  }
  throw new Error(`No free Event short code after ${shortCodeTries} tries`)
}

/**
 * Changes the Org's Event with `shortCode`, if it is still at `version`, isn't
 * Cancelled and isn't a Published Event that has ended, or returns undefined
 * when the Org has none. Its currency changes only while it has no Orders.
 * When its times or location changed, returns what they were and the
 * attendees with an active Registration, as email recipients. Callers check
 * the Member may.
 */
export async function updateEvent(
  db: Db,
  orgId: string,
  shortCode: string,
  version: number,
  input: ValidEventInput,
): Promise<
  | Result<
      { event: Event; change: EventChange; attendees: Addressee[] },
      'EVENT_CONFLICT' | 'EVENT_CANCELLED' | 'EVENT_ENDED' | 'CURRENCY_LOCKED'
    >
  | undefined
> {
  const now = new Date()
  const updated = await events.update(db, orgId, shortCode, version, toValues(input), now)
  if (!updated) {
    // The write already refused, so this read only says why.
    const current = await events.findByShortCode(db, orgId, shortCode)
    if (!current) return undefined
    const closed = closedToEdits(current, now)
    if (closed) return fail(closed)
    if (current.version !== version) return fail('EVENT_CONFLICT')
    return fail('CURRENCY_LOCKED')
  }
  const event = toManagedEvent(updated.after)
  const { startsAt, endsAt, timeZone } = updated.before
  const change = changeOf(
    { startsAt, endsAt, timeZone, location: locationOf(updated.before) },
    event,
  )
  const told = change.timesBefore || change.locationBefore
  const attendees = told ? await recipients(db, updated.personIds) : []
  return ok({ event, change, attendees })
}

/** An email recipient: the Person's id, for logs, and address. */
type Addressee = { id: string; email: string }

async function recipients(db: Db, personIds: string[]): Promise<Addressee[]> {
  const shown = await findPersonsAsShown(db, personIds)
  return [...shown].map(([id, { email }]) => ({ id, email }))
}

/** The Org's Event with `shortCode`, or undefined when the Org has none. */
export async function findEvent(db: Db, orgId: string, shortCode: string) {
  const event = await events.findByShortCode(db, orgId, shortCode)
  return event && toManagedEvent(event)
}

/**
 * Moves the Org's Event with `shortCode` to `to`, Draft to Published or back,
 * if it is still at `version` and nobody is registered for it, or returns
 * undefined when the Org has none. Publishing paid Ticket Types needs the
 * Org's Stripe account to take payments, read live. Callers check the Member may.
 */
export async function changeEventStatus(
  db: Db,
  payments: Payments,
  orgId: string,
  shortCode: string,
  version: number,
  to: StatusTarget,
): Promise<
  | Result<
      Event,
      'EVENT_CONFLICT' | 'EVENT_HAS_REGISTRATIONS' | 'EVENT_ENDED' | 'PAYMENTS_NOT_ENABLED'
    >
  | undefined
> {
  const from = statusBefore(to)
  const now = new Date()
  if (
    to === 'published' &&
    (await hasPaid(db, orgId, shortCode)) &&
    !(await canTakePayments(db, payments, orgId))
  ) {
    return fail('PAYMENTS_NOT_ENABLED')
  }
  const moved = await events.updateStatus(db, orgId, shortCode, version, from, to, now)
  if (moved) return ok(toManagedEvent(moved))
  const found = await events.findByShortCode(db, orgId, shortCode)
  if (!found) return undefined
  // Versions only grow, so a match here means only the end time or the Registrations refused the move.
  if (found.version !== version || found.status !== from) return fail('EVENT_CONFLICT')
  if (to === 'published' && hasEnded(found, now)) return fail('EVENT_ENDED')
  return fail('EVENT_HAS_REGISTRATIONS')
}

/**
 * Cancels the Org's Published Event with `shortCode`, as `personId`, if it is
 * still at `version` and hasn't started, with every active Registration for
 * it. Cancelled is final. Returns the Event and the attendees whose
 * Registrations it cancelled, as email recipients, or undefined when the Org
 * has no such Event. Callers check the Member may.
 */
export async function cancelEvent(
  db: Db,
  orgId: string,
  shortCode: string,
  version: number,
  personId: string,
): Promise<
  Result<{ event: Event; attendees: Addressee[] }, 'EVENT_CONFLICT' | 'EVENT_STARTED'> | undefined
> {
  const cancelled = await events.cancel(db, orgId, shortCode, version, personId)
  if (cancelled) {
    const attendees = await recipients(db, cancelled.personIds)
    return ok({ event: toManagedEvent(cancelled.event), attendees })
  }
  const found = await events.findByShortCode(db, orgId, shortCode)
  if (!found) return undefined
  // Versions only grow, so a match here means only the start time refused the cancel.
  if (found.version === version && found.status === 'published') return fail('EVENT_STARTED')
  return fail('EVENT_CONFLICT')
}

/**
 * The Published or Cancelled Event with `shortCode` as anyone may see it, with
 * its Ticket Types and their prices, or undefined. It has no join link: only
 * Members and registered attendees get that.
 */
export async function findPublishedEvent(db: Db, shortCode: string) {
  const [row, ticketTypes] = await Promise.all([
    events.findPublishedByShortCode(db, shortCode),
    listOfPublished(db, shortCode),
  ])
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
    currency: currency.parse(event.currency),
    location,
    slug: eventSlug(event.title, event.shortCode),
    org: { name: org.name, slug: org.slug },
    ticketTypes,
  }
}

/** The Org's Events, latest start first, a page at a time. */
export async function listEventsOfOrg(db: Db, orgId: string, page: PageInput) {
  const { items, nextCursor } = await events.listForOrg(db, orgId, page)
  return {
    items: items.map((event) => ({ ...event, slug: eventSlug(event.title, event.shortCode) })),
    nextCursor,
  }
}
