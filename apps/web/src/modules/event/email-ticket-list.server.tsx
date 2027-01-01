import type { OrderTicket, RegisteredEvent } from '@venuta/core'
import type { ReactNode } from 'react'
import { EmailRowDetail, EmailTable } from '#/lib/email.server'
import { SessionLines, type TicketSession } from '#/modules/event/email-sessions.server'
import { admissionText } from '#/modules/event/ticket-date'
import { gradientOf, ticketLookColors } from '#/modules/event/ticket-look-colors'
import { m } from '#/paraglide/messages'

/**
 * `tickets` in short: a row for each named one, saying whether its Attendee was `emailed`, then one
 * per Ticket Type and its Sessions for the unnamed, saying whether they are `attached`.
 */
export function EmailTicketList({
  event,
  tickets,
  sessions,
  emailed,
  codes,
  attached,
}: {
  event: Pick<RegisteredEvent, 'startsAt' | 'endsAt' | 'timeZone'>
  tickets: OrderTicket[]
  sessions: ReadonlyMap<string, TicketSession[]>
  emailed: ReadonlySet<string>
  codes: ReadonlyMap<string, { token: string | null }>
  attached: boolean
}) {
  const sessionsOf = ({ id }: OrderTicket) => sessions.get(id) ?? []
  const coverageOf = (ticket: OrderTicket) => (
    <>
      {ticket.admits.kind === 'days' ? (
        <EmailRowDetail>{admissionText(ticket.admits, event)}</EmailRowDetail>
      ) : null}
      <SessionLines sessions={sessionsOf(ticket)} event={event} />
    </>
  )
  const unnamed = new Map<string, { ticket: OrderTicket; count: number }>()
  for (const ticket of tickets) {
    if (ticket.attendeeName !== null) continue
    const key = [ticket.ticketTypeId, ...sessionsOf(ticket).map(({ id }) => id)].join(' ')
    const { count = 0 } = unnamed.get(key) ?? {}
    unnamed.set(key, { ticket, count: count + 1 })
  }
  return (
    <>
      {tickets.map((ticket) => {
        const { id, attendeeName, ticketType: type, look, own } = ticket
        return attendeeName === null ? null : (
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
            coverage={coverageOf(ticket)}
          />
        )
      })}
      {Array.from(unnamed, ([key, { ticket, count }]) => (
        <TicketRow
          key={key}
          look={ticket.look}
          title={m.order_email_unnamed({ count, type: ticket.ticketType })}
          detail={
            attached ? m.order_email_no_names_pdfs({ count }) : m.order_email_no_names({ count })
          }
          coverage={coverageOf(ticket)}
        />
      ))}
    </>
  )
}

/** Under a line, a small ticket in its `look` with `title`, `detail` and what it covers beside it. */
function TicketRow({
  look,
  title,
  detail,
  coverage,
}: {
  look: OrderTicket['look']
  title: string
  detail: string
  coverage: ReactNode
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
        {coverage}
      </td>
    </EmailTable>
  )
}
