import type { ShownPromoCode } from '@venuta/core'
import { formatLongDate, toWallClock } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'

/** The code to send with an Order, or null: one that doesn't work would refuse it. */
export function workingCodeOf(promoCode: ShownPromoCode) {
  switch (promoCode.state) {
    case 'working':
      return promoCode.code
    case 'without_discount':
      return promoCode.works ? promoCode.code : null
    default:
      return null
  }
}

export function promoCodeStarts(
  { code, startsAt }: { code: string; startsAt: Date },
  timeZone: string,
) {
  const [, time = ''] = toWallClock(startsAt, timeZone).split('T')
  return m.registration_promo_code_starts({ code, day: formatLongDate(startsAt, timeZone), time })
}

/**
 * Why the page's promo code lowers no price, or null while it does. One that gives no discount is
 * null too: someone who only opened a Speaker's link needn't know about its code.
 */
export function promoCodeProblem(promoCode: ShownPromoCode, timeZone: string) {
  switch (promoCode.state) {
    case 'ended':
      return m.registration_promo_code_ended(promoCode)
    case 'used_up':
      return m.registration_promo_code_used_up(promoCode)
    case 'scheduled':
      return promoCodeStarts(promoCode, timeZone)
    case 'invalid':
      return m.registration_promo_code_invalid()
    case 'working':
    case 'without_discount':
      return null
  }
}
