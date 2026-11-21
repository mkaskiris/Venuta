import { type Db, fail, ok, type Result } from '@venuta/db'
import * as registrations from '@venuta/db/event/registration.repository'
import { findPersonsAsShown } from '../identity/index.ts'
import type { PageInput } from '../page.ts'
import { toEvent } from './event.ts'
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
  if (registered) return registered.ok ? ok(toEvent(registered.value)) : registered
  // The write already refused, so this read only says why.
  const state = await registrations.findRegistrationState(db, shortCode, personId)
  if (!state) return undefined
  if (state.registered) return fail('ALREADY_REGISTERED')
  if (state.status !== 'published' || state.started) return fail('REGISTRATION_CLOSED')
  return fail('SOLD_OUT')
}

export type RegisteredEvent = ReturnType<typeof toEvent<registrations.RegisteredEventRow>>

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
  const cancelled = await registrations.cancelById(
    db,
    orgId,
    shortCode,
    registrationId,
    organizerId,
  )
  if (!cancelled) {
    const found = await registrations.findOfEvent(db, orgId, shortCode, registrationId)
    if (!found) return undefined
    return fail(found.active ? 'REGISTRATION_CLOSED' : 'REGISTRATION_NOT_ACTIVE')
  }
  const { personId, event } = cancelled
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
  event: registrations.CancelledEventRow & { slug: string }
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
    items: items.map(({ id, personId, status, createdAt, cancelledBy }) => {
      const shown = persons.get(personId)
      if (!shown) throw new Error(`Person ${personId} not found`)
      return {
        id,
        ...shown,
        status,
        registeredAt: createdAt,
        cancelledBy: whoCancelled(status, personId, cancelledBy),
      }
    }),
    nextCursor,
  }
}

/** A Registration as the Event's attendee list shows it. */
export type Attendee = Awaited<ReturnType<typeof listRegistrationsOfEvent>>['items'][number]

/** Who cancelled a Registration: its attendee, or else an organizer (who may since be deleted). */
function whoCancelled(
  status: registrations.AttendeeRow['status'],
  personId: string,
  cancelledBy: string | null,
) {
  if (status === 'active') return null
  return cancelledBy === personId ? 'attendee' : 'organizer'
}
