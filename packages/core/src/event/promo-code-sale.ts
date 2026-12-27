import { type Db, fail, ok, type Result } from '@venuta/db'
import type { EventTx, LockedEvent } from '@venuta/db/event/event.repository'
import * as promoCodes from '@venuta/db/event/promo-code.repository'
import { promoCodeText } from './promo-code-input.ts'
import { type Discount, promoCodeState } from './promo-code-rules.ts'

export type SalePromoCode = {
  id: string
  discount: Discount | null
  covers: (ticketTypeId: string) => boolean
}

export function discountOf({
  discountBp,
  discountCents,
}: Pick<promoCodes.PromoCodeRow, 'discountBp' | 'discountCents'>): Discount | null {
  if (discountBp !== null) return { kind: 'percentage', bp: discountBp }
  if (discountCents !== null) return { kind: 'amount', cents: discountCents }
  return null
}

function toSale(row: promoCodes.PromoCodeRow): SalePromoCode {
  return {
    id: row.id,
    discount: discountOf(row),
    covers: (id) => !row.ticketTypes.length || row.ticketTypes.some((type) => type.id === id),
  }
}

/** The promo code while it works on the Published Event. Visitors get only `shown`: no limits or counts. */
export async function findWorkingPromoCode(db: Db, shortCode: string, typed: string) {
  const code = promoCodeText.safeParse(typed)
  const row = code.success ? await promoCodes.findOfPublished(db, shortCode, code.data) : undefined
  if (!row || promoCodeState(row, new Date()) !== 'working') return undefined
  const sale = toSale(row)
  return {
    ...sale,
    shown: {
      code: row.code,
      discount: sale.discount,
      /** None when it covers all. */
      ticketTypes: row.ticketTypes.map(({ name }) => name),
    },
  }
}

type UsedUp = { ok: false; reason: 'PROMO_CODE_USED_UP'; code: string; remaining: number }

export type PromoCodeIssue =
  | { ok: false; reason: 'PROMO_CODE_INVALID' | 'PROMO_CODE_ENDED' | 'PROMO_CODE_NOT_STARTED' }
  | UsedUp

type OrderLines = { ticketTypeId: string; quantity: number }[]

const placesLeft = ({ maxTickets, usedCount }: promoCodes.PromoCodeRow) =>
  maxTickets === null ? Infinity : Math.max(0, maxTickets - usedCount)

const usedUp = (row: promoCodes.PromoCodeRow): UsedUp => ({
  ok: false,
  reason: 'PROMO_CODE_USED_UP',
  code: row.code,
  remaining: placesLeft(row),
})

/** One without a discount never refuses the Order: null when it can't count every ticket it covers. */
function withPlaces(
  row: promoCodes.PromoCodeRow,
  sale: SalePromoCode,
  lines: OrderLines,
): Result<SalePromoCode | null> | UsedUp {
  const needed = lines.reduce(
    (sum, { ticketTypeId, quantity }) => sum + (sale.covers(ticketTypeId) ? quantity : 0),
    0,
  )
  if (needed <= placesLeft(row)) return ok(sale)
  return sale.discount ? usedUp(row) : ok(null)
}

export async function promoCodeForOrder(
  tx: EventTx,
  event: LockedEvent,
  typed: string,
  lines: OrderLines,
  now: Date,
): Promise<Result<SalePromoCode | null> | PromoCodeIssue> {
  const code = promoCodeText.safeParse(typed)
  const row = code.success
    ? await promoCodes.findOnEvent(tx, event, { code: code.data })
    : undefined
  if (!row) return fail('PROMO_CODE_INVALID')
  const sale = toSale(row)
  const state = promoCodeState(row, now)
  if (!sale.discount && state !== 'working') return ok(null)
  switch (state) {
    case 'off':
      return fail('PROMO_CODE_INVALID')
    case 'ended':
      return fail('PROMO_CODE_ENDED')
    case 'scheduled':
      return fail('PROMO_CODE_NOT_STARTED')
    case 'used_up':
      return usedUp(row)
    case 'working':
      return withPlaces(row, sale, lines)
  }
}

/**
 * It stays on the same tickets whatever its state became, and its limit while they were `stillHeld`.
 * Stripe's `checkout.session.expired` can free their places first, for another Buyer to take.
 */
export async function promoCodeOfHeld(
  tx: EventTx,
  event: LockedEvent,
  held: (OrderLines[number] & { promoCodeId?: string | null })[],
  stillHeld: boolean,
): Promise<Result<SalePromoCode | null> | UsedUp> {
  const carrying = held.filter(({ promoCodeId }) => promoCodeId)
  const id = carrying[0]?.promoCodeId
  if (!id) return ok(null)
  const row = await promoCodes.findOnEvent(tx, event, { id })
  if (!row) throw new Error(`Promo code ${id} of a held Order not found`)
  const sale = {
    ...toSale(row),
    covers: (ticketTypeId: string) => carrying.some((line) => line.ticketTypeId === ticketTypeId),
  }
  return stillHeld ? ok(sale) : withPlaces(row, sale, carrying)
}
