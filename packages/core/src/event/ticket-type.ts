import { type Db, fail, ok, type Result } from '@venuta/db'
import * as events from '@venuta/db/event/event.repository'
import * as promoCodes from '@venuta/db/event/promo-code.repository'
import * as ticketTypes from '@venuta/db/event/ticket-type.repository'
import type { Payments } from '../payments/payments.ts'
import { closedToEdits, type EventClosed } from './event.ts'
import { canTakePayments } from './payment-account.ts'
import { nextTicketLook } from './ticket-look.ts'
import { saleState } from './ticket-sales.ts'
import type { TicketTypeInput } from './ticket-type-input.ts'

function toTicketType(row: ticketTypes.TicketTypeRow, event: { endsAt: Date }, now: Date) {
  return { ...row, sales: saleState(row, event, now) }
}

export type TicketType = ReturnType<typeof toTicketType>

/**
 * The Org's Event with `shortCode`'s Ticket Types, first created first, or
 * undefined when the Org has no such Event. Callers check the reader may.
 */
export async function listTicketTypes(db: Db, orgId: string, shortCode: string) {
  const listed = await ticketTypes.listOfEvent(db, orgId, shortCode)
  // Every Event has a Ticket Type, so none means no such Event.
  const now = new Date()
  return listed.length ? listed.map(({ row, event }) => toTicketType(row, event, now)) : undefined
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
  // A price above 0 needs the Org's Stripe account to take payments, read live.
  if (input.priceCents > 0 && !(await canTakePayments(db, payments, orgId))) {
    return fail('PAYMENTS_NOT_ENABLED')
  }
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    const look = input.look ?? nextTicketLook(await ticketTypes.listLooks(tx, event))
    const added = await ticketTypes.insert(tx, event, { ...input, look, id: crypto.randomUUID() })
    return ok(toTicketType(added, event, now))
  })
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
  const changesPrice = (stored: { priceCents: number }) =>
    stored.priceCents !== input.priceCents && input.priceCents > 0
  // Stripe is asked before the lock; a matching version under it means this price is current.
  const before =
    input.priceCents > 0 ? await ticketTypes.findOfEvent(db, orgId, shortCode, id) : undefined
  const canPay =
    before && changesPrice(before) ? await canTakePayments(db, payments, orgId) : undefined
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    const stored = await ticketTypes.findState(tx, event, id)
    if (!stored) return undefined
    if (stored.version !== version) return fail('TICKET_TYPE_CONFLICT')
    if (changesPrice(stored) && !canPay) return fail('PAYMENTS_NOT_ENABLED')
    if (input.capacity !== null && stored.registeredCount > input.capacity) {
      return fail('CAPACITY_BELOW_REGISTERED')
    }
    const saved = await ticketTypes.update(tx, event, id, version, input)
    return saved && ok(toTicketType(saved, event, now))
  })
}

type HasPromoCodes = { ok: false; reason: 'TICKET_TYPE_HAS_PROMO_CODES'; codes: string[] }

/**
 * Deletes the Org's Ticket Type `id` at its Event with `shortCode`, if it has
 * no Registrations, isn't the Event's last and no promo code is limited to it, or returns undefined when the
 * Org has no such Ticket Type. Callers check the Member may.
 */
export async function deleteTicketType(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
): Promise<
  | Result<null, 'TICKET_TYPE_HAS_REGISTRATIONS' | 'LAST_TICKET_TYPE' | EventClosed>
  | HasPromoCodes
  | undefined
> {
  const now = new Date()
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    const stored = await ticketTypes.findRemovalState(tx, event, id)
    if (!stored) return undefined
    if (stored.hasRegistrations) return fail('TICKET_TYPE_HAS_REGISTRATIONS')
    if (!stored.hasSibling) return fail('LAST_TICKET_TYPE')
    const codes = await promoCodes.codesLimitedTo(tx, event, id)
    if (codes.length) return { ok: false, reason: 'TICKET_TYPE_HAS_PROMO_CODES', codes }
    await ticketTypes.remove(tx, event, id)
    return ok(null)
  })
}
