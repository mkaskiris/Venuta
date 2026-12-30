import type { Session } from '@venuta/core'
import { doorOrder, lastDayOf } from '@venuta/core/rules'
import { m } from '#/paraglide/messages'
import { dayLabel, sessionTimes } from './agenda-days'
import type { Event } from './event.queries'

/**
 * The Sessions to pick a door from, the one on now or next first: those people choose, and `picked`,
 * which stays when it is opened to everyone or deleted meanwhile.
 */
export function doorSessions(
  event: Event,
  sessions: Session[] | undefined,
  picked: Session | undefined,
) {
  const offered = sessions?.filter(({ entry, id }) => entry === 'chosen' && id !== picked?.id) ?? []
  return doorOrder(picked ? [...offered, picked] : offered, event, new Date())
}

/** Those whose list says who is in: also ones opened to everyone, while they have Check-ins to undo. */
export function listedSessions(
  event: Event,
  sessions: Session[] | undefined,
  picked: Session | undefined,
) {
  const kept = sessions?.filter(
    ({ entry, checkedInCount, id }) =>
      entry === 'open' && (checkedInCount > 0 || id === picked?.id),
  )
  return doorOrder(
    [...doorSessions(event, sessions, undefined), ...(kept ?? [])],
    event,
    new Date(),
  )
}

/** When the Session is, with its day at an Event that has several. */
export function sessionWhen(event: Event, session: Session) {
  const oneDay = lastDayOf(event) === 1 && session.day === 1
  return oneDay
    ? sessionTimes(session)
    : `${dayLabel(event, session.day, 'short')} · ${sessionTimes(session)}`
}

export function sessionOption(event: Event, session: Session) {
  return `${session.title} · ${sessionWhen(event, session)}`
}

export function sessionAttendance({ checkedInCount: checkedIn, chosenCount: active }: Session) {
  return m.attendees_attendance({ checkedIn, active })
}
