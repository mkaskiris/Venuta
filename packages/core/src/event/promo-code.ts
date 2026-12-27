import { type Db, fail, ok, type Result } from '@venuta/db'
import * as events from '@venuta/db/event/event.repository'
import * as promoCodes from '@venuta/db/event/promo-code.repository'
import type { PageInput } from '../page.ts'
import { closedToEdits, type EventClosed } from './event.ts'
import type { PromoCodeInput } from './promo-code-input.ts'
import { type Discount, promoCodeState } from './promo-code-rules.ts'

function discountOf({
  discountBp,
  discountCents,
}: Pick<promoCodes.PromoCodeRow, 'discountBp' | 'discountCents'>): Discount | null {
  if (discountBp !== null) return { kind: 'percentage', bp: discountBp }
  if (discountCents !== null) return { kind: 'amount', cents: discountCents }
  return null
}

function toPromoCode(row: promoCodes.PromoCodeRow, now: Date) {
  const { discountBp: _bp, discountCents: _cents, turnedOffAt: _off, ...code } = row
  return { ...code, discount: discountOf(row), state: promoCodeState(row, now) }
}

export type PromoCode = ReturnType<typeof toPromoCode>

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
  { discount, ticketTypeIds, ...input }: PromoCodeInput,
): Promise<
  Result<PromoCode, 'PROMO_CODE_TAKEN' | 'TICKET_TYPE_NOT_ON_EVENT' | EventClosed> | undefined
> {
  const now = new Date()
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    if (ticketTypeIds && !(await promoCodes.areOnEvent(tx, event, ticketTypeIds))) {
      return fail('TICKET_TYPE_NOT_ON_EVENT')
    }
    const inserted = await promoCodes.insert(
      tx,
      event,
      {
        ...input,
        id: crypto.randomUUID(),
        discountBp: discount?.kind === 'percentage' ? discount.bp : null,
        discountCents: discount?.kind === 'amount' ? discount.cents : null,
      },
      ticketTypeIds ?? [],
    )
    return inserted.ok ? ok(toPromoCode(inserted.value, now)) : inserted
  })
}
