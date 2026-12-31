import type { Admission } from './admission.ts'
import type { EventDates } from './agenda.ts'
import { withoutRivals } from './automatic-places.ts'
import { maxTicketsPerOrder } from './order-input.ts'
import {
  canChange,
  choicesFor,
  fewLeft,
  overlaps,
  type SessionChoice,
  type SessionToChoose,
} from './session-choice.ts'

/**
 * A Session as an Order can choose it. `left` is its places left before the Order takes any, null for
 * no limit, and capped so visitors never learn how popular a Session is.
 */
export type OfferedSession = Omit<SessionChoice, 'held' | 'checkedIn' | 'placesLeft'> & {
  left: number | null
}

const mostLeft = maxTicketsPerOrder + fewLeft

/** The Sessions a new ticket covers or can pick, and those that need a separate one, in agenda order. */
export function offeredSessions(
  admits: Admission,
  sessions: (SessionToChoose & Pick<SessionChoice, 'title' | 'room'>)[],
  event: EventDates,
  now: Date,
): OfferedSession[] {
  const left = new Map(
    sessions.map(({ id, places, chosenCount }) => [
      id,
      places === null ? null : Math.min(places - chosenCount, mostLeft),
    ]),
  )
  return choicesFor({ admits, places: [] }, sessions, event, now).map(
    ({ held: _, checkedIn: __, placesLeft: ___, ...session }) => ({
      ...session,
      left: left.get(session.id) ?? null,
    }),
  )
}

export function hasSessionsToChoose(sessions: OfferedSession[]) {
  return sessions.some((session) => canChange({ ...session, held: false, checkedIn: false }))
}

/**
 * Whether an Order asks for Sessions before it is placed: when one of its `tickets` is for a number
 * of them, can take two at the same time, or has `picks` already, which its automatic ones must not
 * replace.
 */
export function asksForSessions(
  tickets: { admits: Admission; sessions: OfferedSession[]; picks?: string[] | undefined }[],
) {
  return tickets.some(({ admits, sessions, picks }) => {
    if (admits.kind === 'sessions') return true
    if (picks && hasSessionsToChoose(sessions)) return true
    const free = sessions.filter(({ refusal }) => refusal === null)
    return withoutRivals(free).length < free.length
  })
}

/** `sessions` for one ticket of an Order, less the places its `others` picked, a list of Session ids each. */
export function choicesInOrder(sessions: OfferedSession[], others: string[][]): SessionChoice[] {
  return sessions.map(({ left: before, ...session }) => {
    const left =
      before === null ? null : before - others.filter((ids) => ids.includes(session.id)).length
    const refusal = session.refusal ?? (left === null || left > 0 ? null : 'full')
    return {
      ...session,
      held: false,
      checkedIn: false,
      refusal,
      placesLeft: refusal === null && left !== null && left <= fewLeft ? left : null,
    }
  })
}

/**
 * What each of an Order's `tickets` has picked, by its key: its `picks` so far, or for a new ticket
 * its automatic ones, given in turn so two tickets never share the last place. One for a number of
 * Sessions starts with none, or with all it can pick when those are exactly its number, also when
 * it has fewer picks.
 */
export function startingPicks(
  tickets: { key: string; admits: Admission; sessions: OfferedSession[] }[],
  picks: Record<string, string[]>,
): Record<string, string[]> {
  const started = Object.fromEntries(
    tickets.flatMap(({ key }) => (picks[key] ? [[key, picks[key]]] : [])),
  )
  for (const { key, admits, sessions } of tickets) {
    const { [key]: had, ...others } = started
    const count = admits.kind === 'sessions' ? admits.count : null
    if (had && (count === null || had.length >= count)) continue
    const free = choicesInOrder(sessions, Object.values(others)).filter(
      ({ refusal }) => refusal === null,
    )
    if (had && free.length !== count) continue
    const first = count === null ? withoutRivals(free) : free.length === count ? free : []
    started[key] = first.map(({ id }) => id)
  }
  return started
}

export function rivalsOf(choice: SessionChoice, choices: SessionChoice[]) {
  return choices.filter(
    (other) => other.id !== choice.id && other.refusal === null && overlaps(choice, other),
  )
}
