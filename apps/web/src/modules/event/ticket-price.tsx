import type { Currency } from '@venuta/core/rules'
import { priceLabel, ticketPriceText } from '#/modules/event/price'
import type { PublishedEventPage } from '#/modules/event/ticket-order'

export function TicketPrice({
  ticketType,
  currency,
  stacked = false,
}: {
  ticketType: PublishedEventPage['event']['ticketTypes'][number]
  currency: Currency
  stacked?: boolean
}) {
  const { priceCents, fullPriceCents } = ticketType
  const price = priceLabel(priceCents, currency)
  if (priceCents === fullPriceCents) return price
  return (
    <>
      <span aria-hidden>
        <s
          className={`font-medium text-muted-foreground ${stacked ? 'block text-[13px] tracking-normal' : 'mr-1.5'}`}
        >
          {priceLabel(fullPriceCents, currency)}
        </s>
        {price}
      </span>
      <span className="sr-only">{ticketPriceText(ticketType, currency)}</span>
    </>
  )
}
