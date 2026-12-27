import { type Currency, type Discount, formatMoney, percentageText } from '@venuta/core/rules'
import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'

/** A Ticket Type's price in its Event's currency, in the page's locale, or "Free". */
export function priceLabel(priceCents: number, currency: Currency) {
  return priceCents === 0 ? m.ticket_types_free() : formatMoney(priceCents, currency, getLocale())
}

export function ticketPriceText(
  { priceCents, fullPriceCents }: { priceCents: number; fullPriceCents: number },
  currency: Currency,
) {
  const price = priceLabel(priceCents, currency)
  return priceCents === fullPriceCents
    ? price
    : m.registration_price_was({ price, fullPrice: priceLabel(fullPriceCents, currency) })
}

/** Such as "20%" or "€15.00"; null for 100%, which callers call free. */
export function discountText(discount: Discount, currency: Currency) {
  if (discount.kind === 'amount') return formatMoney(discount.cents, currency, getLocale())
  return discount.bp === 10_000 ? null : `${percentageText(discount.bp)}%`
}
