import { type BusinessErrorCode, type Db, fail, ok, type Result } from '@venuta/db'
import * as events from '@venuta/db/event/event.repository'
import * as ticketTypes from '@venuta/db/event/ticket-type.repository'
import type { Payments } from '../payments/payments.ts'
import { closedToEdits } from './event.ts'
import { canTakePayments } from './payment-account.ts'
import type { TicketTypeInput } from './ticket-type-input.ts'

export type TicketType = ticketTypes.TicketTypeRow

type EventClosed = 'EVENT_CANCELLED' | 'EVENT_ENDED'

/**
 * Why a guarded write to the Org's Event with `shortCode`, or to its Ticket
 * Type `ticket.id`, refused: the Event takes no edits at `now`, else
 * `ticket.reason` for the Ticket Type as it is. Undefined when there is no
 * such Event or Ticket Type, or nothing to blame.
 */
async function explainRefusal<R extends BusinessErrorCode = never>(
  db: Db,
  orgId: string,
  shortCode: string,
  now: Date,
  ticket?: { id: string; reason: (state: ticketTypes.TicketTypeState) => R },
): Promise<Result<never, EventClosed | R> | undefined> {
  const found = await events.findByShortCode(db, orgId, shortCode)
  if (!found) return undefined
  const closed = closedToEdits(found, now)
  if (closed) return fail(closed)
  if (!ticket) return undefined
  const state = await ticketTypes.findState(db, orgId, shortCode, ticket.id)
  return state && fail(ticket.reason(state))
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
  const price = await checkPrice(db, payments, orgId, input)
  if (!price.ok) return price
  const added = await ticketTypes.insert(
    db,
    orgId,
    shortCode,
    { ...input, id: crypto.randomUUID() },
    now,
  )
  return added ? ok(added) : explainRefusal(db, orgId, shortCode, now)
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
  // A closed Event refuses before the live read of Stripe the price may need.
  const found = await events.findByShortCode(db, orgId, shortCode)
  if (!found) return undefined
  const closed = closedToEdits(found, now)
  if (closed) return fail(closed)
  const stored = await ticketTypes.findState(db, orgId, shortCode, id)
  if (!stored) return undefined
  if (stored.version !== version) return fail('TICKET_TYPE_CONFLICT')
  // Only a new price needs Stripe.
  if (stored.priceCents !== input.priceCents) {
    const price = await checkPrice(db, payments, orgId, input)
    if (!price.ok) return price
  }
  const updated = await ticketTypes.update(db, orgId, shortCode, id, version, input, now)
  if (updated) return ok(updated)
  return explainRefusal(db, orgId, shortCode, now, {
    id,
    reason: (state) =>
      state.version === version ? 'CAPACITY_BELOW_REGISTERED' : 'TICKET_TYPE_CONFLICT',
  })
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
  return explainRefusal(db, orgId, shortCode, now, {
    id,
    reason: (state) =>
      state.hasRegistrations ? 'TICKET_TYPE_HAS_REGISTRATIONS' : 'LAST_TICKET_TYPE',
  })
}
