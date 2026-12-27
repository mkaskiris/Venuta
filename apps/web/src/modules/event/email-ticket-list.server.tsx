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
  attached,
}: {
  tickets: OrderTicket[]
  emailed: ReadonlySet<string>
  attached: boolean
}) {
  const unnamed = new Map<string, { look: OrderTicket['look']; count: number }>()
  for (const { attendeeName, ticketType, look } of tickets) {
    if (attendeeName !== null) continue
    unnamed.set(ticketType, { look, count: (unnamed.get(ticketType)?.count ?? 0) + 1 })
  }
  return (
    <>
      {tickets.map(({ id, attendeeName, ticketType: type, look }) =>
        attendeeName === null ? null : (
          <TicketRow
            key={id}
            look={look}
            title={attendeeName}
            detail={emailed.has(id) ? m.order_email_emailed({ type }) : type}
          />
        ),
      )}
      {Array.from(unnamed, ([type, { look, count }]) => (
        <TicketRow
          key={type}
          look={look}
          title={m.order_email_unnamed({ count, type })}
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
