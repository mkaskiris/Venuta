import { type Db, fail, ok, type Result } from '@venuta/db'
import * as registrations from '@venuta/db/event/registration.repository'
import { locationOf } from './event.ts'
import { eventSlug } from './short-code.ts'

/**
 * Registers the Person for the Published Event with `shortCode`, or registers
 * them again after they cancelled. Returns the Event, for the confirmation
 * email, or undefined when there is no such Event.
 */
export async function registerForEvent(
  db: Db,
  shortCode: string,
  personId: string,
): Promise<
  Result<RegisteredEvent, 'REGISTRATION_CLOSED' | 'SOLD_OUT' | 'ALREADY_REGISTERED'> | undefined
> {
  const registered = await registrations.register(db, shortCode, personId, crypto.randomUUID())
  if (registered) return registered.ok ? ok(toRegisteredEvent(registered.value)) : registered
  // The write already refused, so this read only says why.
  const state = await registrations.findRegistrationState(db, shortCode, personId)
  if (!state) return undefined
  if (state.registered) return fail('ALREADY_REGISTERED')
  if (state.status !== 'published' || state.started) return fail('REGISTRATION_CLOSED')
  return fail('SOLD_OUT')
}

function toRegisteredEvent({
  venueName,
  venueAddress,
  onlineUrl,
  organizationId: _,
  ticketTypeId: __,
  ...event
}: registrations.RegisteredEventRow) {
  return {
    ...event,
    location: locationOf({ venueName, venueAddress, onlineUrl }),
    slug: eventSlug(event.title, event.shortCode),
  }
}

export type RegisteredEvent = ReturnType<typeof toRegisteredEvent>

/**
 * Cancels the Person's Registration for the Event with `shortCode` until it
 * starts. Undefined when they have no active Registration for it.
 */
export async function cancelRegistration(
  db: Db,
  shortCode: string,
  personId: string,
): Promise<Result<null, 'REGISTRATION_CLOSED'> | undefined> {
  if (await registrations.cancel(db, shortCode, personId)) return ok(null)
  const state = await registrations.findRegistrationState(db, shortCode, personId)
  return state?.registered ? fail('REGISTRATION_CLOSED') : undefined
}

/**
 * Whether the Person's Registration for the Event with `shortCode` is active,
 * and if so the join link of an online Event.
 */
export async function findRegistration(db: Db, shortCode: string, personId: string) {
  const found = await registrations.findActiveRegistration(db, shortCode, personId)
  return found && { joinLink: found.onlineUrl }
}

/** The Events the Person is registered for that haven't ended, soonest first. */
export async function listRegisteredEvents(db: Db, personId: string) {
  const events = await registrations.listActiveOfPerson(db, personId)
  return events.map((event) => ({ ...event, slug: eventSlug(event.title, event.shortCode) }))
}
