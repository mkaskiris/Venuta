import { type Currency, formatMoney } from '@venuta/core/rules'
import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'

/** A Ticket Type's price in its Event's currency, in the page's locale, or "Free". */
export function priceLabel(priceCents: number, currency: Currency) {
  return priceCents === 0 ? m.ticket_types_free() : formatMoney(priceCents, currency, getLocale())
}
