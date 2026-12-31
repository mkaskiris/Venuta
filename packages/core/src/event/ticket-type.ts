import { type Db, fail, ok, type Result } from '@venuta/db'
import * as events from '@venuta/db/event/event.repository'
import * as promoCodes from '@venuta/db/event/promo-code.repository'
import { listSessions } from '@venuta/db/event/session-place.repository'
import * as ticketTypes from '@venuta/db/event/ticket-type.repository'
import type { Payments } from '../payments/payments.ts'
import type { Admission } from './admission.ts'
import { dayOfDate, type EventDates } from './agenda.ts'
import { closedToEdits, type EventClosed } from './event.ts'
import { canTakePayments } from './payment-account.ts'
import { canList, coversFewer, type SessionToChoose } from './session-choice.ts'
import { daysOfEvent, keepsAdmission } from './ticket-days.ts'
import { nextTicketLook } from './ticket-look.ts'
import { ticketSales } from './ticket-sales.ts'
import type { TicketTypeInput } from './ticket-type-input.ts'

/** Its `sales` leave out the places left, which Members see as numbers. */
function toTicketType(
  row: ticketTypes.TicketTypeRow,
  event: EventDates & Pick<events.EventRow, 'agendaPublishedAt'>,
  sessions: SessionToChoose[],
  now: Date,
) {
  return { ...row, sales: ticketSales({ ...row, hasRoom: true }, event, sessions, now) }
}

/** The Event's Sessions, when one of `types` has its Buyer pick from them or has a list. */
async function sessionsFor(
  db: Db | events.EventTx,
  event: Parameters<typeof listSessions>[1],
  types: { admits: Pick<Admission, 'kind' | 'listed'> }[],
) {
  return types.some(({ admits }) => admits.kind === 'sessions' || admits.listed)
    ? listSessions(db, event)
    : []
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
  const [first] = listed
  if (!first) return undefined
  const sessions = await sessionsFor(
    db,
    first.event,
    listed.map(({ row }) => row),
  )
  return listed.map(({ row, event }) => toTicketType(row, event, sessions, now))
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
): Promise<
  Result<TicketType, 'PAYMENTS_NOT_ENABLED' | 'EVENT_CONFLICT' | EventClosed> | undefined
> {
  const now = new Date()
  // A price above 0 needs the Org's Stripe account to take payments, read live.
  if (input.priceCents > 0 && !(await canTakePayments(db, payments, orgId))) {
    return fail('PAYMENTS_NOT_ENABLED')
  }
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    const sessions = await sessionsFor(tx, event, [input])
    const admits = admissionOn(event, input.admits, sessions)
    if (!admissible(admits, event, sessions)) return fail('EVENT_CONFLICT')
    const look = input.look ?? nextTicketLook(await ticketTypes.listLooks(tx, event))
    const added = await ticketTypes.insert(tx, event, {
      ...input,
      admits,
      look,
      id: crypto.randomUUID(),
    })
    return ok(toTicketType(added, event, sessions, now))
  })
}

/**
 * Changes the Org's Ticket Type `id` at its Event with `shortCode`, if it is
 * still at `version`, or returns undefined when the Org has no such Ticket
 * Type. A new price applies to later sales only. Once it has Registrations, what it admits to
 * is fixed, except that days and listed Sessions can be added, and a list dropped for any Session. Callers check the Member may.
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
      | 'PAYMENTS_NOT_ENABLED'
      | 'TICKET_TYPE_CONFLICT'
      | 'EVENT_CONFLICT'
      | 'TICKET_TYPE_ADMISSION_FIXED'
      | 'CAPACITY_BELOW_REGISTERED'
      | EventClosed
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
    const sessions = await sessionsFor(tx, event, [stored, input])
    const admits = admissionOn(event, input.admits, sessions, stored.admits)
    if (!admissible(admits, event, sessions, stored.admits)) return fail('EVENT_CONFLICT')
    if (
      stored.hasRegistrations &&
      (!keepsAdmission(stored.admits, admits) || coversFewer(stored.admits, admits, sessions))
    ) {
      return fail('TICKET_TYPE_ADMISSION_FIXED')
    }
    const saved = await ticketTypes.update(tx, event, id, version, { ...input, admits })
    return saved && ok(toTicketType(saved, event, sessions, now))
  })
}

/** With the Sessions `stored` has on its list that the organizer can't take off: opened to everyone, or on another day. */
function admissionOn(
  event: EventDates,
  { listed, ...input }: Admission<string>,
  sessions: SessionToChoose[],
  stored?: Admission,
): Admission {
  const admits: Admission =
    input.kind === 'days'
      ? { ...input, days: [...new Set(input.days)].sort().map((date) => dayOfDate(event, date)) }
      : input
  if (!listed) return admits
  const kept = sessions.filter(
    (session) => stored?.listed?.includes(session.id) && !canList(admits, session, event),
  )
  return { ...admits, listed: [...new Set([...listed, ...kept.map(({ id }) => id)])] }
}

const daysOf = (admits: Admission | undefined) => (admits?.kind === 'days' ? admits.days : [])

/**
 * Whether each of its days is one of the Event's and each listed Session one people choose there, or
 * was `stored` before the Event was shortened or the Session opened to everyone.
 */
function admissible(
  admits: Admission,
  event: EventDates,
  sessions: SessionToChoose[],
  stored?: Admission,
) {
  const days = new Set([...daysOfEvent(event), ...daysOf(stored)])
  const ids = new Set(
    sessions.flatMap(({ id, entry }) =>
      entry === 'chosen' || stored?.listed?.includes(id) ? [id] : [],
    ),
  )
  return (
    daysOf(admits).every((day) => days.has(day)) && (admits.listed ?? []).every((id) => ids.has(id))
  )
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
