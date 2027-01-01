import { type Db, fail, ok, type Result } from '@venuta/db'
import * as events from '@venuta/db/event/event.repository'
import * as performers from '@venuta/db/event/performer.repository'
import * as sessions from '@venuta/db/event/session.repository'
import * as sessionPlaces from '@venuta/db/event/session-place.repository'
import type { EventDates } from './agenda.ts'
import { byAgendaOrder, type SessionTimes } from './agenda-order.ts'
import {
  closedToEdits,
  type EventClosed,
  ticketRecipients,
  toEvent,
  unpaidRecipients,
} from './event.ts'
import { choicesFor, instantsOf, isSameTime, tellsHolders } from './session-choice.ts'
import type { SessionInput } from './session-input.ts'

export type Session = sessions.SessionRow

/**
 * The Org's Event with `shortCode`'s Sessions in agenda order, or undefined when the
 * Org has no such Event. Callers check the reader may.
 */
export async function listSessions(db: Db, orgId: string, shortCode: string) {
  const listed = await sessions.listOfEvent(db, orgId, shortCode)
  return listed?.sort(byAgendaOrder)
}

/**
 * Adds a Session with its Performers to the Org's Event with `shortCode`, or returns
 * undefined when the Org has none. Callers check the Member may.
 */
export function addSession(
  db: Db,
  orgId: string,
  shortCode: string,
  { performerIds, ...values }: SessionInput,
): Promise<Result<Session, 'PERFORMER_NOT_ON_EVENT' | EventClosed> | undefined> {
  const now = new Date()
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    if (!(await allOnEvent(tx, event, performerIds))) return fail('PERFORMER_NOT_ON_EVENT')
    return ok(await sessions.insert(tx, event, crypto.randomUUID(), values, performerIds))
  })
}

type LimitTooLow = { ok: false; reason: 'SESSION_LIMIT_BELOW_CHOSEN'; chosenCount: number }

/** What those who chose a Session are told once it changed: `times` are its own, in the Event's zone. */
type SessionNews = {
  event: Pick<ReturnType<typeof toEvent<events.LockedEvent>>, 'slug' | 'title'>
  session: string
  times: EventDates
}

/** What a holder can do in My tickets: `choose` another Session, `view` their ticket, or `none`. */
type SessionLink = 'choose' | 'view' | 'none'

/** Holders by what they can do in My tickets, or the Buyers whose Order is `unpaid`. */
export type SessionAudience = SessionLink | 'unpaid'

type Told = {
  audiences: { audience: SessionAudience; recipients: { id: string; email: string }[] }[]
}

export type MovedSession = SessionNews & { timesBefore: EventDates } & Told

export type DeletedSession = SessionNews & Told

function newsOf(event: events.LockedEvent, session: SessionTimes & { title: string }): SessionNews {
  return { event: toEvent(event), session: session.title, times: timesOf(event, session) }
}

function timesOf(event: events.LockedEvent, session: SessionTimes): EventDates {
  return { ...instantsOf(session, event), timeZone: event.timeZone }
}

/**
 * Changes the Session `id` of the Org's Event with `shortCode` and replaces its Performers,
 * if it is still at `version`, or returns undefined when the Event has no such Session. Those who
 * chose it keep their places, also once it is open or without a limit. Returns whom to tell when
 * its day or times changed, unless `emailHolders` is off. Callers check the Member may.
 */
export async function updateSession(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
  version: number,
  { performerIds, ...values }: SessionInput,
  emailHolders: boolean,
): Promise<
  | Result<
      { session: Session; moved: MovedSession | null },
      'SESSION_CONFLICT' | 'PERFORMER_NOT_ON_EVENT' | EventClosed
    >
  | LimitTooLow
  | undefined
> {
  const saved = await withSession(
    db,
    orgId,
    shortCode,
    id,
    version,
    async (tx, event, before, now) => {
      const { chosenCount } = before
      if (values.places !== null && values.places < chosenCount) {
        return { ok: false, reason: 'SESSION_LIMIT_BELOW_CHOSEN', chosenCount } as const
      }
      if (!(await allOnEvent(tx, event, performerIds))) return fail('PERFORMER_NOT_ON_EVENT')
      const updated = await sessions.update(tx, event, id, version, values, performerIds)
      if (!updated) return undefined
      const told = emailHolders && !isSameTime(before, updated) && tellsHolders(before, event, now)
      if (!told) return ok({ session: updated, told: null })
      const chose = await whoChose(tx, event, id)
      const links = await linksOf(tx, event, chose.holders, now, false)
      const news = { ...newsOf(event, updated), timesBefore: timesOf(event, before) }
      return ok({ session: updated, told: { news, chose, links } })
    },
  )
  if (!saved?.ok) return saved
  const { session, told } = saved.value
  if (!told) return ok({ session, moved: null })
  const audiences = await audiencesOf(db, told.chose, told.links)
  return ok({ session, moved: { ...told.news, audiences } })
}

/**
 * Deletes the Session `id` with its places, if `updateSession` could change it, and returns whom
 * to tell.
 */
export async function deleteSession(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
  version: number,
): Promise<Result<DeletedSession | null, 'SESSION_CONFLICT' | EventClosed> | undefined> {
  const deleted = await withSession(
    db,
    orgId,
    shortCode,
    id,
    version,
    async (tx, event, gone, now) => {
      // Its places go with it.
      const chose = tellsHolders(gone, event, now) ? await whoChose(tx, event, id) : null
      await sessions.remove(tx, event, id, version)
      if (!chose) return ok(null)
      const links = await linksOf(tx, event, chose.holders, now, true)
      return ok({ news: newsOf(event, gone), chose, links })
    },
  )
  if (!deleted?.ok || !deleted.value) return deleted
  const { news, chose, links } = deleted.value
  return ok({ ...news, audiences: await audiencesOf(db, chose, links) })
}

/** The active tickets with a place in the Session `id`, and the Buyers still paying for one. */
async function whoChose(tx: events.EventTx, event: events.LockedEvent, id: string) {
  return {
    holders: await sessionPlaces.listHolders(tx, event, id),
    pending: await sessionPlaces.listPendingBuyers(tx, event, id),
  }
}

/**
 * The addresses to tell, each once, by the most that one of its tickets lets it do; a Buyer's
 * unpaid Order only when they have none.
 */
async function audiencesOf(
  db: Db,
  { holders, pending }: Awaited<ReturnType<typeof whoChose>>,
  links: ReadonlyMap<string, SessionLink>,
) {
  const told = new Set<string>()
  const audiences: Told['audiences'] = []
  for (const link of ['choose', 'view', 'none'] as const) {
    const listed = await ticketRecipients(
      db,
      holders.filter(({ id }) => links.get(id) === link),
    )
    const recipients = listed.filter(({ email }) => !told.has(email))
    for (const { email } of recipients) told.add(email)
    if (recipients.length) audiences.push({ audience: link, recipients })
  }
  const unpaid = await unpaidRecipients(db, pending, told)
  if (unpaid.length) audiences.push({ audience: 'unpaid', recipients: unpaid })
  return audiences
}

/**
 * The link for each of the tickets `holders`, to another Session only when it `lostPlace`. Read
 * after the write: a deleted Session's Check-ins are gone.
 */
async function linksOf(
  tx: events.EventTx,
  event: events.LockedEvent,
  holders: sessionPlaces.SessionHolder[],
  now: Date,
  lostPlace: boolean,
) {
  const listed = await sessionPlaces.listSessions(tx, event)
  const places = await sessionPlaces.listOf(
    tx,
    event,
    holders.map(({ id }) => id),
  )
  const placesByTicket = new Map<string, typeof places>()
  for (const place of places) {
    const own = placesByTicket.get(place.registrationId)
    if (own) own.push(place)
    else placesByTicket.set(place.registrationId, [place])
  }
  return new Map(
    holders.map(({ id, admits, attendeeEmail, personId, checkedIn }): [string, SessionLink] => {
      const own = placesByTicket.get(id) ?? []
      const locked = checkedIn || own.some(({ checkedInAt }) => checkedInAt)
      // A Check-in stops its Attendee claiming the ticket, so My tickets doesn't show it to them.
      if (attendeeEmail && !personId && locked) return [id, 'none']
      if (!lostPlace) return [id, 'view']
      const choices = choicesFor({ admits, places: own }, listed, event, now)
      const canChoose = choices.some(({ held, refusal }) => !held && refusal === null)
      return [id, canChoose ? 'choose' : 'view']
    }),
  )
}

/** Runs `write` with the Event locked, once it takes edits and has the Session `id` at `version`. */
function withSession<R>(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
  version: number,
  write: (
    tx: events.EventTx,
    event: events.LockedEvent,
    stored: NonNullable<Awaited<ReturnType<typeof sessions.findState>>>,
    now: Date,
  ) => Promise<R>,
): Promise<R | Result<never, 'SESSION_CONFLICT' | EventClosed> | undefined> {
  const now = new Date()
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    const stored = await sessions.findState(tx, event, id)
    if (stored === undefined) return undefined
    if (stored.version !== version) return fail('SESSION_CONFLICT')
    return write(tx, event, stored, now)
  })
}

async function allOnEvent(tx: events.EventTx, event: events.LockedEvent, performerIds: string[]) {
  if (!performerIds.length) return true
  const onEvent = await performers.idsOnEvent(tx, event)
  return performerIds.every((id) => onEvent.has(id))
}
