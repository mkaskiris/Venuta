import type { OrderTicket } from '@venuta/core'
import { EmailRowDetail, EmailTable } from '#/lib/email.server'
import { gradientOf, ticketLookColors } from '#/modules/event/ticket-look-colors'
import { m } from '#/paraglide/messages'

/**
 * `tickets` in short: a row for each named one, saying whether its Attendee was `emailed`, then one
 * per Ticket Type for the unnamed, saying whether they are `attached`.
 */
export function EmailTicketList({
  tickets,
  emailed,
  codes,
  attached,
}: {
  tickets: OrderTicket[]
  emailed: ReadonlySet<string>
  codes: ReadonlyMap<string, { token: string | null }>
  attached: boolean
}) {
  const unnamed = new Map<string, { ticket: OrderTicket; count: number }>()
  for (const ticket of tickets) {
    if (ticket.attendeeName !== null) continue
    const { count = 0 } = unnamed.get(ticket.ticketTypeId) ?? {}
    unnamed.set(ticket.ticketTypeId, { ticket, count: count + 1 })
  }
  return (
    <>
      {tickets.map(({ id, attendeeName, ticketType: type, look, own }) =>
        attendeeName === null ? null : (
          <TicketRow
            key={id}
            look={look}
            title={attendeeName}
            detail={
              emailed.has(id)
                ? m.order_email_emailed({ type })
                : own && codes.get(id)?.token
                  ? m.order_email_own_code_later({ type })
                  : type
            }
          />
        ),
      )}
      {Array.from(unnamed, ([ticketTypeId, { ticket, count }]) => (
        <TicketRow
          key={ticketTypeId}
          look={ticket.look}
          title={m.order_email_unnamed({ count, type: ticket.ticketType })}
          detail={
            attached ? m.order_email_no_names_pdfs({ count }) : m.order_email_no_names({ count })
          }
        />
      ))}
    </>
  )
}

/** Under a line, a small ticket in its `look` with `title` and `detail` beside it. */
function TicketRow({
  look,
  title,
  detail,
}: {
  look: OrderTicket['look']
  title: string
  detail: string
}) {
  const cell = { padding: '12px 0', borderTop: '1px solid #e6e9ed' }
  return (
    <EmailTable width="100%">
      <td className="line" data-skip-in-text={true} style={{ ...cell, width: 44 }}>
        <EmailTable>
          <td
            style={{
              width: 28,
              height: 36,
              borderRadius: 6,
              backgroundColor: ticketLookColors[look].flat,
              backgroundImage: gradientOf(look),
              fontSize: 0,
              lineHeight: 0,
            }}
          >
            &nbsp;
          </td>
        </EmailTable>
      </td>
      <td
        className="fg line"
        style={{ ...cell, fontSize: 15, lineHeight: 1.45, fontWeight: 700, color: '#1a2029' }}
      >
        {title}
        <EmailRowDetail>{detail}</EmailRowDetail>
      </td>
    </EmailTable>
  )
}
