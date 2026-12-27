import { type Db, fail, ok, type Result } from '@venuta/db'
import type { EventTx, LockedEvent } from '@venuta/db/event/event.repository'
import * as promoCodes from '@venuta/db/event/promo-code.repository'
import { promoCodeText } from './promo-code-input.ts'
import { type Discount, promoCodeState } from './promo-code-rules.ts'

export type SalePromoCode = {
  id: string
  code: string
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
    code: row.code,
    discount: discountOf(row),
    covers: (id) => !row.ticketTypes.length || row.ticketTypes.some((type) => type.id === id),
  }
}

/** What a visitor learns of the promo code their page has: never its limits or counts. */
export type ShownPromoCode =
  /** `ticketTypes` are the names of those it covers; none when it covers all. */
  | { state: 'working'; code: string; discount: Discount; ticketTypes: string[] }
  | { state: 'ended' | 'used_up'; code: string }
  | { state: 'scheduled'; code: string; startsAt: Date }
  /** It is off, or the Event has no such code: which one stays a secret. */
  | { state: 'invalid' }
  | { state: 'without_discount'; code: string; works: boolean }

export async function findShownPromoCode(
  db: Db,
  shortCode: string,
  typed: string,
): Promise<{ shown: ShownPromoCode; sale?: SalePromoCode }> {
  const typedCode = pageCode(typed)
  const row =
    typedCode === null ? undefined : await promoCodes.findOfPublished(db, shortCode, typedCode)
  if (!row) return { shown: { state: 'invalid' } }
  const { code } = row
  const sale = toSale(row)
  const state = promoCodeState(row, new Date())
  if (!sale.discount) {
    return { shown: { state: 'without_discount', code, works: state === 'working' } }
  }
  switch (state) {
    case 'off':
      return { shown: { state: 'invalid' } }
    case 'ended':
    case 'used_up':
      return { shown: { state, code } }
    case 'scheduled':
      return { shown: { state, code, startsAt: startOf(row) } }
    case 'working': {
      const ticketTypes = row.ticketTypes.map(({ name }) => name)
      return { shown: { state, code, discount: sale.discount, ticketTypes }, sale }
    }
  }
}

export async function offersPromoCode(db: Db, shortCode: string): Promise<boolean> {
  const discounts = await promoCodes.listDiscountsOfPublished(db, shortCode)
  const now = new Date()
  return discounts.some((code) => promoCodeState(code, now) === 'working')
}

function startOf({ id, startsAt }: promoCodes.PromoCodeRow) {
  if (!startsAt) throw new Error(`Scheduled promo code ${id} has no start`)
  return startsAt
}

type UsedUp = { ok: false; reason: 'PROMO_CODE_USED_UP'; code: string; remaining: number }

export type PromoCodeIssue =
  | { ok: false; reason: 'PROMO_CODE_INVALID' }
  | { ok: false; reason: 'PROMO_CODE_ENDED'; code: string }
  | {
      ok: false
      reason: 'PROMO_CODE_NOT_STARTED'
      code: string
      startsAt: Date
      timeZone: string
    }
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

/** `typed` as the page's URL has it, or null when no code can be that. */
export function pageCode(typed: string | null): string | null {
  return promoCodeText.safeParse(typed).data ?? null
}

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
      return { ok: false, reason: 'PROMO_CODE_ENDED', code: row.code }
    case 'scheduled':
      return {
        ok: false,
        reason: 'PROMO_CODE_NOT_STARTED',
        code: row.code,
        startsAt: startOf(row),
        timeZone: event.timeZone,
      }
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
