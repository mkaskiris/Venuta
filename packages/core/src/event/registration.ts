import { type Db, fail, ok, type Result } from '@venuta/db'
import * as events from '@venuta/db/event/event.repository'
import * as registrations from '@venuta/db/event/registration.repository'
import { findPersonsAsShown } from '../identity/index.ts'
import { findOrg } from '../organization/index.ts'
import type { PageInput } from '../page.ts'
import { hasStarted, toEvent } from './event.ts'
import { eventSlug } from './short-code.ts'
import { vatAmountCents } from './vat.ts'

/**
 * Registers the Person for the Published Event with `shortCode` on its free
 * Ticket Type `ticketTypeId`, through a new free Order in the Event's
 * currency, or registers them again after they cancelled. Returns the Event
 * and its Org's support email, for the confirmation email, or undefined when
 * there is no such Event or Ticket Type.
 */
export async function registerForEvent(
  db: Db,
  shortCode: string,
  ticketTypeId: string,
  personId: string,
): Promise<
  | Result<
      RegisteredEvent,
      'REGISTRATION_CLOSED' | 'SOLD_OUT' | 'ALREADY_REGISTERED' | 'TICKET_TYPE_NOT_FREE'
    >
  | undefined
> {
  const now = new Date()
  const key = { publicShortCode: shortCode }
  const registered = await events.withLockedEvent(db, key, async (tx, event) => {
    const state = await registrations.findRegisterState(tx, event, ticketTypeId, personId)
    if (state.registered) return fail('ALREADY_REGISTERED')
    if (event.status !== 'published' || hasStarted(event, now)) return fail('REGISTRATION_CLOSED')
    const { ticketType } = state
    if (!ticketType) return undefined
    // Paid Ticket Types are bought through Stripe Checkout (VEN-59).
    if (ticketType.priceCents !== 0) return fail('TICKET_TYPE_NOT_FREE')
    if (ticketType.capacity !== null && ticketType.registeredCount >= ticketType.capacity) {
      return fail('SOLD_OUT')
    }
    const { priceCents, vatRateBp } = ticketType
    await registrations.register(
      tx,
      event,
      { id: ticketTypeId, priceCents, vatRateBp },
      personId,
      { registrationId: crypto.randomUUID(), orderId: crypto.randomUUID() },
      vatAmountCents(priceCents, vatRateBp),
    )
    return ok(toEvent<events.EventRow>(event))
  })
  if (!registered?.ok) return registered
  const event = registered.value
  return ok({ ...event, supportEmail: await supportEmailOf(db, event.organizationId) })
}

export type RegisteredEvent = ReturnType<typeof toEvent<events.EventRow>> & {
  supportEmail: string
}

async function supportEmailOf(db: Db, orgId: string) {
  const org = await findOrg(db, orgId)
  // The foreign key cascades, so an Event's Org always exists.
  if (!org) throw new Error(`Org ${orgId} is missing`)
  return org.supportEmail
}

/**
 * Cancels the Person's Registration for the Event with `shortCode` until it
 * starts. Undefined when they have no active Registration for it.
 */
export async function cancelRegistration(
  db: Db,
  shortCode: string,
  personId: string,
): Promise<Result<null, 'REGISTRATION_CLOSED'> | undefined> {
  const now = new Date()
  return events.withLockedEvent(db, { publicShortCode: shortCode }, async (tx, event) => {
    const active = await registrations.findActive(tx, event, personId)
    if (!active) return undefined
    if (hasStarted(event, now)) return fail('REGISTRATION_CLOSED')
    await registrations.cancel(tx, event, active, personId)
    return ok(null)
  })
}

/**
 * Cancels the Org's Registration `registrationId` at its Event with
 * `shortCode`, as the organizer `organizerId`, until the Event starts. Returns
 * the attendee's email and the Event, for the email that tells them, or
 * undefined when the Org's Event has no such Registration. Callers check the
 * Member may.
 */
export async function cancelAttendeeRegistration(
  db: Db,
  orgId: string,
  shortCode: string,
  registrationId: string,
  organizerId: string,
): Promise<
  Result<CancelledRegistration, 'REGISTRATION_CLOSED' | 'REGISTRATION_NOT_ACTIVE'> | undefined
> {
  const now = new Date()
  const cancelled = await events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const found = await registrations.findById(tx, event, registrationId)
    if (!found) return undefined
    if (found.status !== 'active') return fail('REGISTRATION_NOT_ACTIVE')
    if (hasStarted(event, now)) return fail('REGISTRATION_CLOSED')
    await registrations.cancel(tx, event, found, organizerId)
    const { title, startsAt, endsAt, timeZone } = event
    return ok({
      personId: found.personId,
      event: { title, startsAt, endsAt, timeZone, shortCode: event.shortCode },
    })
  })
  if (!cancelled?.ok) return cancelled
  const { personId, event } = cancelled.value
  const attendee = (await findPersonsAsShown(db, [personId])).get(personId)
  if (!attendee) throw new Error(`Person ${personId} not found`)
  return ok({
    email: attendee.email,
    event: { ...event, slug: eventSlug(event.title, event.shortCode) },
  })
}

/** A Registration an organizer cancelled: whom to tell, and about which Event. */
export type CancelledRegistration = {
  email: string
  event: registrations.ListedEventRow & { slug: string }
}

/**
 * Whether the Person's Registration for the Event with `shortCode` is active,
 * and if so the join link of an online Event and the Org's support email.
 */
export async function findRegistration(db: Db, shortCode: string, personId: string) {
  const found = await registrations.findActiveRegistration(db, shortCode, personId)
  return found && { joinLink: found.onlineUrl, supportEmail: await supportEmailOf(db, found.orgId) }
}

/** The Events the Person is registered for that haven't ended, soonest first. */
export async function listRegisteredEvents(db: Db, personId: string) {
  const events = await registrations.listActiveOfPerson(db, personId)
  return events.map((event) => ({ ...event, slug: eventSlug(event.title, event.shortCode) }))
}

/**
 * The Registrations, active and cancelled, for the Org's Event with
 * `shortCode`, newest first, a page at a time, with each attendee's name and
 * email. Callers check that the reader may see them.
 */
export async function listRegistrationsOfEvent(
  db: Db,
  orgId: string,
  shortCode: string,
  page: PageInput,
) {
  const { items, nextCursor } = await registrations.listOfEvent(db, orgId, shortCode, page)
  const persons = await findPersonsAsShown(
    db,
    items.map((item) => item.personId),
  )
  return {
    items: items.map(({ id, personId, status, createdAt }) => {
      const shown = persons.get(personId)
      if (!shown) throw new Error(`Person ${personId} not found`)
      return {
        id,
        ...shown,
        registeredAt: createdAt,
        status,
      }
    }),
    nextCursor,
  }
}

/** A Registration as the Event's attendee list shows it: its `status` says whether it is still active. */
export type Attendee = Awaited<ReturnType<typeof listRegistrationsOfEvent>>['items'][number]
