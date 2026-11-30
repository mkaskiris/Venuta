import { type Db, fail, ok, type Result } from '@venuta/db'
import * as events from '@venuta/db/event/event.repository'
import * as ticketTypes from '@venuta/db/event/ticket-type.repository'
import type { Payments } from '../payments/payments.ts'
import { canTakePayments } from './payment-account.ts'
import type { TicketTypeInput } from './ticket-type-input.ts'

export type TicketType = ticketTypes.TicketTypeRow

type EventClosed = 'EVENT_CANCELLED' | 'EVENT_ENDED'

/** Why the Org's Event with `shortCode` takes no edits at `now`, if it doesn't; undefined when it has none. */
async function whyClosed(
  db: Db,
  orgId: string,
  shortCode: string,
  now: Date,
): Promise<Result<void, EventClosed> | undefined> {
  const found = await events.findByShortCode(db, orgId, shortCode)
  if (!found) return undefined
  if (found.status === 'cancelled') return fail('EVENT_CANCELLED')
  if (found.status === 'published' && found.endsAt <= now) return fail('EVENT_ENDED')
  return ok(undefined)
}

/** A price above 0 needs the Org's Stripe account to take payments, read live. */
async function checkPrice(
  db: Db,
  payments: Payments,
  orgId: string,
  input: TicketTypeInput,
): Promise<Result<void, 'PAYMENTS_NOT_ENABLED'>> {
  if (input.priceCents === 0 || (await canTakePayments(db, payments, orgId))) return ok(undefined)
  return fail('PAYMENTS_NOT_ENABLED')
}

/**
 * The Org's Event with `shortCode`'s Ticket Types, first created first, or
 * undefined when the Org has no such Event. Callers check the reader may.
 */
export async function listTicketTypes(db: Db, orgId: string, shortCode: string) {
  const listed = await ticketTypes.listOfEvent(db, orgId, shortCode)
  // Every Event has a Ticket Type, so none means no such Event.
  return listed.length ? listed : undefined
}

/**
 * Adds a Ticket Type to the Org's Event with `shortCode`, or returns
 * undefined when the Org has none. Callers check the Member may.
 */
export async function addTicketType(
  db: Db,
  payments: Payments,
  orgId: string,
  shortCode: string,
  input: TicketTypeInput,
): Promise<Result<TicketType, 'PAYMENTS_NOT_ENABLED' | EventClosed> | undefined> {
  const now = new Date()
  const closed = await whyClosed(db, orgId, shortCode, now)
  if (!closed?.ok) return closed
  const price = await checkPrice(db, payments, orgId, input)
  if (!price.ok) return price
  const added = await ticketTypes.insert(
    db,
    orgId,
    shortCode,
    { ...input, id: crypto.randomUUID() },
    now,
  )
  if (added) return ok(added)
  // Cancelled, ended or deleted meanwhile.
  const closedSince = await whyClosed(db, orgId, shortCode, now)
  return closedSince?.ok ? undefined : closedSince
}

/**
 * Changes the Org's Ticket Type `id` at its Event with `shortCode`, if it is
 * still at `version`, or returns undefined when the Org has no such Ticket
 * Type. A new price applies to later sales only. Callers check the Member may.
 */
export async function updateTicketType(
  db: Db,
  payments: Payments,
  orgId: string,
  shortCode: string,
  id: string,
  version: number,
  input: TicketTypeInput,
): Promise<
  | Result<
      TicketType,
      'PAYMENTS_NOT_ENABLED' | 'TICKET_TYPE_CONFLICT' | 'CAPACITY_BELOW_REGISTERED' | EventClosed
    >
  | undefined
> {
  const now = new Date()
  const price = await checkPrice(db, payments, orgId, input)
  if (!price.ok) return price
  const updated = await ticketTypes.update(db, orgId, shortCode, id, version, input, now)
  if (updated) return ok(updated)
  // The write already refused, so these reads only say why.
  const state = await ticketTypes.findState(db, orgId, shortCode, id)
  if (!state) return undefined
  const closed = await whyClosed(db, orgId, shortCode, now)
  if (closed && !closed.ok) return closed
  if (state.version !== version) return fail('TICKET_TYPE_CONFLICT')
  return fail('CAPACITY_BELOW_REGISTERED')
}

/**
 * Deletes the Org's Ticket Type `id` at its Event with `shortCode`, if it has
 * no Registrations and isn't the Event's last, or returns undefined when the
 * Org has no such Ticket Type. Callers check the Member may.
 */
export async function deleteTicketType(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
): Promise<
  Result<null, 'TICKET_TYPE_HAS_REGISTRATIONS' | 'LAST_TICKET_TYPE' | EventClosed> | undefined
> {
  const now = new Date()
  if (await ticketTypes.remove(db, orgId, shortCode, id, now)) return ok(null)
  const state = await ticketTypes.findState(db, orgId, shortCode, id)
  if (!state) return undefined
  const closed = await whyClosed(db, orgId, shortCode, now)
  if (closed && !closed.ok) return closed
  if (state.registeredCount > 0 || state.hasRegistrations) {
    return fail('TICKET_TYPE_HAS_REGISTRATIONS')
  }
  return fail('LAST_TICKET_TYPE')
}
