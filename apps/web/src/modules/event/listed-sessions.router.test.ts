import { call } from '@orpc/server'
import type { Session } from '@venuta/core'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { signedInPerson } from '#/testing/auth'
import {
  addFreeTicketType,
  addSession,
  alwaysOnSale,
  limitToSessions,
  moveToDay,
  onDays,
  orgWithPublishedEvent,
  type PublishedOrg,
  register,
  sessionsOnTickets,
  showAgenda,
  wholeEvent,
} from '#/testing/event'
import { event } from './event.router'

const kinds = {
  'the whole Event': wholeEvent,
  'some days': onDays('2099-05-20', '2099-05-21'),
  '1 Session': { kind: 'sessions', count: 1 },
} as const

type Kind = keyof typeof kinds
type Listed = 'talk' | 'interviews' | 'lunch'

/**
 * A shown three-day agenda and a free ticket for `kind`, limited to the Sessions `listed`. The
 * masterclass runs at the same time as the talk.
 */
async function orgWithListedTicket(kind: Kind, listed: Listed[] | 'any') {
  const org = await orgWithPublishedEvent({ endsAt: '2099-05-22T17:00', timeZone: 'UTC' })
  const sessions = {
    masterclass: await addSession(org, 'Masterclass'),
    talk: await addSession(org, 'Talk'),
    interviews: await addSession(org, 'Interviews', { day: 2 }),
    lunch: await addSession(org, 'Lunch', { startsAt: '12:00', endsAt: '13:00', entry: 'open' }),
  }
  await showAgenda(org)
  const type = await addFreeTicketType(org, null, { admits: kinds[kind] })
  if (listed !== 'any')
    await limitToSessions(
      org,
      type.id,
      listed.map((name) => sessions[name]),
    )
  const buy = (context: ORPCContext, chosen?: Session[]) =>
    register(context, org.code, type.id, {
      admits: kinds[kind],
      ...(chosen && { sessions: chosen }),
    })
  return { ...org, ...sessions, type, buy }
}

/** What a visitor sees of the ticket: its state, and the Sessions it offers with why each can't be picked. */
async function offerOf(org: PublishedOrg, id: string) {
  const context = await signedInPerson('Visitor')
  const { event: page } = await call(event.getPublished, { code: org.code }, { context })
  const type = page.ticketTypes.find((each) => each.id === id)
  return {
    sales: type?.sales.state,
    sessions: type?.sessions.map(({ title, refusal }) => [title, refusal]),
  }
}

async function onlySeat(org: PublishedOrg) {
  const [seat] = await org.owner
    .getDb()
    .select()
    .from(schema.registration)
    .where(eq(schema.registration.eventId, org.id))
  if (!seat) throw new Error('No seat')
  return seat
}

async function change(context: ORPCContext, org: PublishedOrg, sessions: Session[]) {
  const { id: registrationId, version } = await onlySeat(org)
  const sessionIds = sessions.map(({ id }) => id)
  return call(
    event.changeSessions,
    { code: org.code, registrationId, version, sessionIds },
    { context },
  )
}

describe.each(['the whole Event', 'some days'] as const)('a ticket for %s with a list', (kind) => {
  it('gets the listed Sessions by itself, the unlisted one at the same time being no overlap', async () => {
    const org = await orgWithListedTicket(kind, ['talk', 'interviews'])
    const ada = await signedInPerson('Ada')

    await org.buy(ada)

    expect(await sessionsOnTickets(ada, org)).toEqual([['Talk', 'Interviews']])
    expect((await offerOf(org, org.type.id)).sessions).toEqual([
      ['Talk', null],
      ['Lunch', 'open'],
      ['Interviews', null],
    ])
  })
})

describe.each(Object.keys(kinds) as Kind[])('a ticket for %s with a list', (kind) => {
  it('is refused an unlisted Session while buying and when changing', async () => {
    const org = await orgWithListedTicket(kind, ['talk', 'interviews'])
    const ada = await signedInPerson('Ada')
    const refused = { code: 'SESSION_NOT_OFFERED', defined: true }

    await expect(org.buy(ada, [org.masterclass])).rejects.toMatchObject(refused)

    await org.buy(ada, [org.talk])
    await expect(change(ada, org, [org.masterclass])).rejects.toMatchObject(refused)
    await change(ada, org, [org.interviews])
    expect(await sessionsOnTickets(ada, org)).toEqual([['Interviews']])
  })

  it('covers no Session people choose once its last listed one is deleted', async () => {
    const org = await orgWithListedTicket(kind, ['talk'])
    await call(
      event.deleteSession,
      { orgSlug: org.slug, code: org.code, sessionId: org.talk.id, version: org.talk.version },
      { context: org.owner },
    )
    const ada = await signedInPerson('Ada')

    await expect(org.buy(ada, [org.masterclass])).rejects.toMatchObject({
      code: 'SESSION_NOT_OFFERED',
    })
    expect(await offerOf(org, org.type.id)).toEqual(
      kind === '1 Session'
        ? { sales: 'too_few_sessions', sessions: [] }
        : { sales: 'on_sale', sessions: [['Lunch', 'open']] },
    )
  })

  it('keeps its list when an organizer edits the Ticket Type', async () => {
    const org = await orgWithListedTicket(kind, ['talk'])
    const { id: ticketTypeId, version } = org.type
    const ticketType = { ...org.type, ...alwaysOnSale, name: 'Renamed', admits: kinds[kind] }
    await call(
      event.updateTicketType,
      { orgSlug: org.slug, code: org.code, ticketTypeId, version, ticketType },
      { context: org.owner },
    )

    await expect(org.buy(await signedInPerson('Ada'), [org.masterclass])).rejects.toMatchObject({
      code: 'SESSION_NOT_OFFERED',
    })
  })
})

it.each([
  ['its number on the list', ['talk', 'interviews'], 2, 'on_sale'],
  ['fewer than its number on the list', ['talk'], 2, 'too_few_sessions'],
  ['one on the list that opened to everyone', ['talk', 'lunch'], 2, 'too_few_sessions'],
] as const)('a ticket for 2 Sessions with %s', async (_, listed, count, state) => {
  const org = await orgWithListedTicket('the whole Event', 'any')
  const type = await addFreeTicketType(org, null, { admits: { kind: 'sessions', count } })
  await limitToSessions(
    org,
    type.id,
    listed.map((name) => org[name]),
  )

  expect((await offerOf(org, type.id)).sales).toBe(state)
})

describe('the door of a Session', () => {
  /** Ada's whole-Event ticket, sold before the agenda, so without a place, and later limited to `listed`. */
  async function scanAt(places: number | null, isListed: boolean) {
    const org = await orgWithPublishedEvent({ endsAt: '2099-05-22T17:00', timeZone: 'UTC' })
    await register(await signedInPerson('Ada'), org.code)
    const talk = await addSession(org, 'Talk')
    const masterclass = await addSession(org, 'Masterclass', { places })
    await limitToSessions(org, org.ticketTypeId, isListed ? [masterclass] : [talk])
    await moveToDay(org, 1)
    const { checkInToken: token } = await onlySeat(org)
    return call(
      event.checkInByCode,
      { orgSlug: org.slug, code: org.code, token, sessionId: masterclass.id },
      { context: org.owner },
    )
  }

  it.each([
    null,
    5,
  ])('refuses a ticket without it on its list, with a limit of %s', async (places) => {
    await expect(scanAt(places, false)).rejects.toMatchObject({
      code: 'TICKET_NOT_FOR_SESSION',
      defined: true,
    })
  })

  it('lets in one with it on its list', async () => {
    await expect(scanAt(null, true)).resolves.toMatchObject({ alreadyCheckedIn: false })
  })
})
