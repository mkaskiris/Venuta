import type { ReactNode } from 'react'
import { Button } from '#/components/ui/button'
import { priceLabel } from '#/modules/event/price'
import { TicketSwatch } from '#/modules/event/ticket'
import type { EventStack, PublishedEventPage, TicketOrder } from '#/modules/event/ticket-order'
import { TicketPrice } from '#/modules/event/ticket-price'
import { salesText } from '#/modules/event/ticket-sales'
import { m } from '#/paraglide/messages'

/**
 * The bar at the bottom of an Event's page on a phone: where the visitor stands, and the button that
 * opens the ticket choice. Without the button once registration is `closed`.
 */
export function TicketBar({
  page: { event, viewer },
  order: { count, chosenByBuyer, totalCents },
  stack: { chosen },
  closed,
  onOpen,
}: {
  page: PublishedEventPage
  order: TicketOrder
  stack: EventStack
  closed: boolean
  onOpen: () => void
}) {
  if (!chosen) return null
  const chosenTickets = m.registration_count({ count })
  const total = priceLabel(totalCents, event.currency)
  const { sales, timeZone } = event
  const nothingLeft = sales.state === 'sold_out' && !viewer?.hasTickets && !viewer?.paymentPending
  const noSales = sales.state === 'sold_out' ? null : salesText(sales, timeZone)

  function status(front: NonNullable<typeof chosen>): [title: string, detail: ReactNode] {
    if (closed) {
      return [m.registration_closed(), viewer?.registered ? m.registration_registered() : null]
    }
    if (viewer?.paymentPending) return [m.registration_payment_pending(), noSales]
    if (viewer?.registered) {
      return [m.registration_registered(), chosenByBuyer ? `${chosenTickets} · ${total}` : noSales]
    }
    if (chosenByBuyer) return [chosenTickets, total]
    if (sales.state === 'ended') return [m.registration_sales_ended(), null]
    if (sales.state === 'scheduled') return [m.registration_not_on_sale_yet(), noSales]
    return [
      front.name,
      salesText(front.sales, timeZone) ?? (
        <TicketPrice key="price" ticketType={front} currency={event.currency} />
      ),
    ]
  }

  function action() {
    if (nothingLeft) return m.registration_sold_out()
    if (chosenByBuyer) return m.events_public_continue()
    if (sales.state !== 'on_sale' || viewer?.hasTickets || viewer?.paymentPending) {
      return m.events_public_see_tickets()
    }
    return chosen?.sales.state === 'on_sale'
      ? m.events_public_get_ticket()
      : m.events_public_other_tickets()
  }

  const [title, detail] = status(chosen)
  return (
    // Sticky and not fixed, so at the end of the page it sits below the last content.
    <div
      data-slot="ticket-bar"
      className="sticky bottom-0 z-20 mt-auto flex items-center gap-3 border-t bg-background/82 px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-sm backdrop-blur-lg lg:hidden"
    >
      {closed ? null : <TicketSwatch look={chosen.look} faded={chosen.sales.state !== 'on_sale'} />}
      <p className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{title}</span>
        {detail ? <span className="text-muted-foreground">{detail}</span> : null}
      </p>
      {closed ? null : (
        <Button size="lg" disabled={nothingLeft} onClick={onOpen}>
          {action()}
        </Button>
      )}
    </div>
  )
}
