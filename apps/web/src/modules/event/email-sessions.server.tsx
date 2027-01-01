import { type SessionChoice, sessionDate } from '@venuta/core/rules'
import { EmailRow, EmailRowDetail, EmailTable } from '#/lib/email.server'
import { formatDay } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'

/** A Session a ticket has a place in, as its emails and PDF show it. */
export type TicketSession = Pick<
  SessionChoice,
  'id' | 'day' | 'startsAt' | 'endsAt' | 'title' | 'room'
>

type Listed = { sessions: TicketSession[]; event: Parameters<typeof sessionDate>[0] }

const small = { fontSize: 14, lineHeight: 1.5, fontWeight: 400, color: '#5c646f' }
const ink = '#1a2029'

/** A ticket's `sessions`, in agenda order, under each day; nothing when it has none. */
export function SessionsRow({ sessions, event }: Listed) {
  if (!sessions.length) return null
  const days = [...new Set(sessions.map(({ day }) => day))]
  return (
    <EmailRow label={m.order_email_sessions()}>
      {days.map((day, index) => (
        <div key={day} style={{ marginTop: index ? 12 : 0 }}>
          <div className="muted" style={small}>
            {formatDay(sessionDate(event, day), 'short')}
          </div>
          {sessions
            .filter((session) => session.day === day)
            .map(({ id, startsAt, endsAt, title, room }) => (
              <EmailTable key={id} width="100%">
                <td
                  className="muted"
                  valign="top"
                  style={{ ...small, width: 92, padding: '3px 0', whiteSpace: 'nowrap' }}
                >
                  {`${startsAt} – ${endsAt}`}
                </td>
                <td
                  className="fg"
                  style={{
                    padding: '3px 0 3px 10px',
                    fontSize: 15,
                    lineHeight: 1.4,
                    fontWeight: 700,
                    color: ink,
                  }}
                >
                  {title}
                  {room ? <span className="muted" style={small}>{` · ${room}`}</span> : null}
                </td>
              </EmailTable>
            ))}
        </div>
      ))}
    </EmailRow>
  )
}

/** The same in short, a line each, for a ticket in a list. */
export function SessionLines({ sessions, event }: Listed) {
  return sessions.map(({ id, day, startsAt, title, room }) => (
    <EmailRowDetail key={id}>
      {`${formatDay(sessionDate(event, day), 'short')}, ${startsAt} · `}
      <b className="fg" style={{ color: ink }}>
        {title}
      </b>
      {room ? ` · ${room}` : null}
    </EmailRowDetail>
  ))
}
