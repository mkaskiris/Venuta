import type { OrderTicket, RegisteredEvent } from '@venuta/core'
import type { DatedTicket } from '@venuta/core/rules'
import { Img } from 'react-email'
import { EmailTable } from '#/lib/email.server'
import { gradientOf, ticketLookColors } from '#/modules/event/ticket-look-colors'
import { ticketDay } from '#/modules/event/when-and-where.server'
import { m } from '#/paraglide/messages'

/** The same in light and dark, so nothing on the ticket but its notches has a class dark recolours. */
const ink = '#090f1c'
const caption = {
  fontSize: 11,
  fontWeight: 700,
  letterSpacing: '.08em',
  textTransform: 'uppercase',
  color: ink,
} as const

/** The most characters of the Org's and the Ticket Type's name that fit on one line together. */
const maxOnOneLine = 26

/** Without a QR code, and below one. */
const daySizes = { day: [44, 26], days: [34, 26], months: [18, 18] } as const

/** What an email shows of a ticket. */
export type ShownTicket = Pick<
  OrderTicket,
  'ticketType' | 'look' | 'admits' | 'own' | 'attendeeName'
>

/** The ticket in its Ticket Type's look, with its QR code or, without a `code`, a larger date. */
export function EmailTicket({
  ticket,
  event,
  code,
}: {
  ticket: ShownTicket & Pick<DatedTicket, 'sessions'>
  event: Pick<RegisteredEvent, 'startsAt' | 'endsAt' | 'timeZone' | 'org'>
  code: { src: string; label: string } | undefined
}) {
  const { org } = event
  const { day, start, span } = ticketDay(ticket, event)
  const oneLine = org.name.length + ticket.ticketType.length <= maxOnOneLine
  return (
    <EmailTable
      className="ticket"
      align="center"
      width="280"
      style={{ width: 280, margin: '20px auto 28px' }}
    >
      <td
        style={{
          borderRadius: 18,
          backgroundColor: ticketLookColors[ticket.look].flat,
          backgroundImage: gradientOf(ticket.look),
        }}
      >
        {oneLine ? (
          <EmailTable width="100%">
            <td style={{ ...caption, padding: '18px 0 12px 20px' }}>{org.name}</td>
            <td align="right" style={{ ...caption, padding: '18px 20px 12px 8px' }}>
              {ticket.ticketType}
            </td>
          </EmailTable>
        ) : (
          <EmailTable width="100%">
            <td style={{ ...caption, padding: '18px 20px 12px', lineHeight: 1.5 }}>
              {org.name}
              <br />
              {ticket.ticketType}
            </td>
          </EmailTable>
        )}
        {code ? (
          <EmailTable width="100%">
            <td align="center" style={{ padding: '0 20px' }}>
              <Img
                src={code.src}
                alt={code.label}
                width={240}
                height={240}
                style={{ display: 'block', borderRadius: 10, color: ink }}
              />
            </td>
          </EmailTable>
        ) : null}
        <EmailTable width="100%">
          <td
            className={code ? undefined : 'date'}
            style={{
              padding: code ? '14px 0 8px 20px' : '4px 0 8px 20px',
              fontSize: daySizes[span][code ? 1 : 0],
              lineHeight: 1,
              fontWeight: 800,
              letterSpacing: '-.02em',
              textTransform: 'uppercase',
              whiteSpace: 'nowrap',
              color: ink,
            }}
          >
            {day}
          </td>
          <td
            align="right"
            valign="bottom"
            style={{ ...caption, padding: '0 20px 10px 8px', whiteSpace: 'nowrap' }}
          >
            {start}
          </td>
        </EmailTable>
        <EmailTable width="100%">
          <Notch side="left" />
          <td data-skip-in-text={true} style={{ fontSize: 0, lineHeight: 0 }}>
            <EmailTable width="100%">
              <td style={{ borderTop: '2px dashed #46787c', height: 0 }}>&nbsp;</td>
            </EmailTable>
          </td>
          <Notch side="right" />
        </EmailTable>
        <EmailTable width="100%">
          <td
            style={{
              padding: '8px 20px 18px',
              fontSize: 16,
              fontWeight: 700,
              lineHeight: 1.3,
              color: ink,
            }}
          >
            {ticket.attendeeName ?? (ticket.own ? m.registration_yours() : m.attendees_unnamed())}
          </td>
        </EmailTable>
      </td>
    </EmailTable>
  )
}

/** A rounded cell in the card's colour, as mail apps ignore masks. */
function Notch({ side }: { side: 'left' | 'right' }) {
  return (
    <td
      className="card"
      data-skip-in-text={true}
      style={{
        width: 11,
        height: 22,
        fontSize: 0,
        lineHeight: 0,
        backgroundColor: '#ffffff',
        borderRadius: side === 'left' ? '0 11px 11px 0' : '11px 0 0 11px',
      }}
    >
      &nbsp;
    </td>
  )
}
