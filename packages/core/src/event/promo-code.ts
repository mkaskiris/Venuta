import { type Db, fail, ok, type Result } from '@venuta/db'
import * as events from '@venuta/db/event/event.repository'
import * as promoCodes from '@venuta/db/event/promo-code.repository'
import type { PageInput } from '../page.ts'
import { closedToEdits, type EventClosed } from './event.ts'
import type { PromoCodeInput } from './promo-code-input.ts'
import { promoCodeState } from './promo-code-rules.ts'
import { discountOf } from './promo-code-sale.ts'

function toPromoCode(row: promoCodes.PromoCodeRow, now: Date) {
  const { discountBp: _bp, discountCents: _cents, turnedOffAt: _off, ...code } = row
  return { ...code, discount: discountOf(row), state: promoCodeState(row, now) }
}

export type PromoCode = ReturnType<typeof toPromoCode>

function toStored({ discount, ticketTypeIds, ...input }: PromoCodeInput) {
  return {
    ticketTypeIds: ticketTypeIds ?? [],
    values: {
      ...input,
      discountBp: discount?.kind === 'percentage' ? discount.bp : null,
      discountCents: discount?.kind === 'amount' ? discount.cents : null,
    },
  }
}

/**
 * The Org's Event with `shortCode`'s promo codes, last created first, or undefined when the
 * Org has no such Event. Callers check the reader may.
 */
export async function listPromoCodes(db: Db, orgId: string, shortCode: string, page: PageInput) {
  const listed = await promoCodes.listOfEvent(db, orgId, shortCode, page)
  if (!listed) return undefined
  const now = new Date()
  return { ...listed, items: listed.items.map((row) => toPromoCode(row, now)) }
}

/**
 * Adds a promo code to the Org's Event with `shortCode`, or returns undefined when the Org
 * has none. Callers check the Member may.
 */
export function addPromoCode(
  db: Db,
  orgId: string,
  shortCode: string,
  input: PromoCodeInput,
): Promise<
  Result<PromoCode, 'PROMO_CODE_TAKEN' | 'TICKET_TYPE_NOT_ON_EVENT' | EventClosed> | undefined
> {
  const now = new Date()
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    const { ticketTypeIds, values } = toStored(input)
    if (!(await promoCodes.areOnEvent(tx, event, ticketTypeIds))) {
      return fail('TICKET_TYPE_NOT_ON_EVENT')
    }
    const id = crypto.randomUUID()
    const inserted = await promoCodes.insert(tx, event, { ...values, id }, ticketTypeIds)
    return inserted.ok ? ok(toPromoCode(inserted.value, now)) : inserted
  })
}

type LimitBelowUsed = { ok: false; reason: 'PROMO_CODE_LIMIT_BELOW_USED'; usedCount: number }

/**
 * Changes the promo code `id` of the Org's Event with `shortCode`, if it is still at `version`, or
 * returns undefined when the Event has no such code. Orders already placed keep their prices.
 * Callers check the Member may.
 */
export function updatePromoCode(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
  version: number,
  input: PromoCodeInput,
): Promise<
  | Result<
      PromoCode,
      | 'PROMO_CODE_CONFLICT'
      | 'PROMO_CODE_TEXT_FIXED'
      | 'PROMO_CODE_TAKEN'
      | 'TICKET_TYPE_NOT_ON_EVENT'
      | EventClosed
    >
  | LimitBelowUsed
  | undefined
> {
  const now = new Date()
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    const stored = await promoCodes.findOnEvent(tx, event, { id })
    if (!stored) return undefined
    if (stored.version !== version) return fail('PROMO_CODE_CONFLICT')
    if (input.code !== stored.code) {
      if (stored.hasRegistrations) return fail('PROMO_CODE_TEXT_FIXED')
      if (await promoCodes.findOnEvent(tx, event, { code: input.code })) {
        return fail('PROMO_CODE_TAKEN')
      }
    }
    if (input.maxTickets !== null && input.maxTickets < stored.usedCount) {
      return { ok: false, reason: 'PROMO_CODE_LIMIT_BELOW_USED', usedCount: stored.usedCount }
    }
    const { ticketTypeIds, values } = toStored(input)
    if (!(await promoCodes.areOnEvent(tx, event, ticketTypeIds))) {
      return fail('TICKET_TYPE_NOT_ON_EVENT')
    }
    return ok(toPromoCode(await promoCodes.update(tx, event, id, values, ticketTypeIds), now))
  })
}

/**
 * Turns the promo code `id` of the Org's Event with `shortCode` on or off, or returns undefined
 * when the Event has no such code. It takes no version: stopping a leaked code must not fail
 * because someone else edited it. Callers check the Member may.
 */
export function turnPromoCode(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
  on: boolean,
): Promise<Result<PromoCode, EventClosed> | undefined> {
  const now = new Date()
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    const stored = await promoCodes.findOnEvent(tx, event, { id })
    if (!stored) return undefined
    const isOn = stored.turnedOffAt === null
    const row =
      isOn === on
        ? stored
        : await promoCodes.update(tx, event, id, { turnedOffAt: on ? null : now })
    return ok(toPromoCode(row, now))
  })
}

/**
 * Deletes the promo code `id` of the Org's Event with `shortCode`, if it is still at `version`
 * and no Registration ever carried it, or returns undefined when the Event has no such code.
 * Callers check the Member may.
 */
export function deletePromoCode(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
  version: number,
): Promise<
  Result<null, 'PROMO_CODE_CONFLICT' | 'PROMO_CODE_HAS_REGISTRATIONS' | EventClosed> | undefined
> {
  const now = new Date()
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    const stored = await promoCodes.findOnEvent(tx, event, { id })
    if (!stored) return undefined
    if (stored.version !== version) return fail('PROMO_CODE_CONFLICT')
    if (stored.hasRegistrations) return fail('PROMO_CODE_HAS_REGISTRATIONS')
    await promoCodes.remove(tx, event, id)
    return ok(null)
  })
}
