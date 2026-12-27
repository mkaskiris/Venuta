/** What a promo code takes off each ticket it covers. */
export type Discount =
  /** In basis points: 2500 is 25%. */
  | { kind: 'percentage'; bp: number }
  /** In minor units of the Event's currency. */
  | { kind: 'amount'; cents: number }

/** Stripe refuses a smaller charge (https://docs.stripe.com/currencies), so such a price becomes 0. */
const smallestCharge = 50

/** `priceCents` after `discount`, in whole minor units. Without one it never changes. */
export function discountedPrice(priceCents: number, discount: Discount | null): number {
  if (!discount) return priceCents
  const price =
    discount.kind === 'percentage'
      ? Math.round((priceCents * (10_000 - discount.bp)) / 10_000)
      : priceCents - discount.cents
  return price < smallestCharge ? 0 : price
}

export type PromoCodeState = 'off' | 'ended' | 'used_up' | 'scheduled' | 'working'

/** Whether a promo code works at `now`, or the first reason why not. */
export function promoCodeState(
  code: {
    turnedOffAt: Date | null
    startsAt: Date | null
    endsAt: Date | null
    maxTickets: number | null
    /** Its pending and active Registrations. */
    usedCount: number
  },
  now: Date,
): PromoCodeState {
  if (code.turnedOffAt) return 'off'
  if (code.endsAt && code.endsAt <= now) return 'ended'
  if (code.maxTickets !== null && code.usedCount >= code.maxTickets) return 'used_up'
  if (code.startsAt && code.startsAt > now) return 'scheduled'
  return 'working'
}
