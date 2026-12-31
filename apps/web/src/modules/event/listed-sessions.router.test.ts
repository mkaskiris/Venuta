import { call } from '@orpc/server'
import type { Session } from '@venuta/core'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { contextOf, refusals, signedInPerson } from '#/testing/auth'
import {
  addFreeTicketType,
  addSession,
  alwaysOnSale,
  cancelOwnTicket,
  limitToSessions,
  moveToDay,
  onDays,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  type PublishedOrg,
  register,
  sessionsOnTickets,
  showAgenda,
  summit,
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
 * masterclass, with `places`, runs at the same time as the talk. `buy` sends the list as it was then.
 */
async function orgWithListedTicket(kind: Kind, listed: Listed[] | 'any', places?: number) {
  const org = await orgWithPublishedEvent({ endsAt: '2099-05-22T17:00', timeZone: 'UTC' })
  const sessions = {
    masterclass: await addSession(org, 'Masterclass', { places: places ?? null }),
    talk: await addSession(org, 'Talk'),
    interviews: await addSession(org, 'Interviews', { day: 2 }),
    lunch: await addSession(org, 'Lunch', { startsAt: '12:00', endsAt: '13:00', entry: 'open' }),
  }
  await showAgenda(org)
  const type = await addFreeTicketType(org, null, { admits: kinds[kind] })
  const list = listed === 'any' ? undefined : listed.map((name) => sessions[name])
  if (list) await limitToSessions(org, type.id, list)
  const admits = { ...kinds[kind], ...(list && { listed: list.map(({ id }) => id) }) }
  const buy = (context: ORPCContext, chosen?: Session[]) =>
    register(context, org.code, type.id, {
      admits,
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

function seatsOf(org: PublishedOrg) {
  return org.owner
    .getDb()
    .select()
    .from(schema.registration)
    .where(eq(schema.registration.eventId, org.id))
}

async function onlySeat(org: PublishedOrg) {
  const [seat] = await seatsOf(org)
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

function deleteSession(org: PublishedOrg, { id: sessionId, version }: Session) {
  return call(
    event.deleteSession,
    { orgSlug: org.slug, code: org.code, sessionId, version },
    { context: org.owner },
  )
}

describe.each(['the whole Event', 'some days'] as const)('a ticket for %s with a list', (kind) => {
  it('gets the listed Sessions by itself, the unlisted one at the same time being no overlap', async () => {
    const org = await orgWithListedTicket(kind, ['talk', 'interviews'])
    const ada = await signedInPerson('Ada')

    await org.buy(ada)

    expect(await sessionsOnTickets(ada, org)).toEqual([['Talk', 'Interviews']])
    expect((await offerOf(org, org.type.id)).sessions).toEqual([
      ['Masterclass', 'separate'],
      ['Talk', null],
      ['Lunch', 'open'],
      ['Interviews', null],
    ])
  })

  it('shows its holder the unlisted Session as one that needs a separate ticket', async () => {
    const org = await orgWithListedTicket(kind, ['talk'])
    const ada = await signedInPerson('Ada')
    await org.buy(ada)

    const { id: registrationId } = await onlySeat(org)
    const { choices } = await call(
      event.sessionChoices,
      { code: org.code, registrationId },
      { context: ada },
    )
    expect(choices.map(({ title, held, refusal }) => [title, held, refusal])).toEqual([
      ['Masterclass', false, 'separate'],
      ['Talk', true, null],
      ['Lunch', false, 'open'],
      ['Interviews', false, 'separate'],
    ])
  })
})

describe.each(Object.keys(kinds) as Kind[])('a ticket for %s with a list', (kind) => {
  it.each([
    undefined,
    5,
  ])('is refused an unlisted Session while buying and when changing, with a limit of %s', async (places) => {
    const org = await orgWithListedTicket(kind, ['talk', 'interviews'], places)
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
    await deleteSession(org, org.talk)
    const ada = await signedInPerson('Ada')

    await expect(org.buy(ada, [org.masterclass])).rejects.toMatchObject({
      code: 'SESSION_NOT_OFFERED',
    })
    expect(await offerOf(org, org.type.id)).toEqual(
      kind === '1 Session'
        ? { sales: 'too_few_sessions', sessions: [] }
        : {
            sales: 'on_sale',
            sessions: [
              ['Masterclass', 'separate'],
              ['Lunch', 'open'],
              ['Interviews', 'separate'],
            ],
          },
    )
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

describe('the list an organizer sets', () => {
  type Org = Awaited<ReturnType<typeof orgWithListedTicket>>

  const typeOf = async (org: Org, context = org.owner) => {
    const input = { orgSlug: org.slug, code: org.code }
    const types = await call(event.ticketTypes, input, { context })
    const type = types.find(({ id }) => id === org.type.id)
    if (!type) throw new Error('No Ticket Type')
    return type
  }

  /** Saves the Ticket Type for `kind` with `listed`, from its current version. */
  async function save(
    org: Org,
    kind: Kind,
    listed: { id: string }[] | 'any',
    context: ORPCContext = org.owner,
  ) {
    const { version } = await typeOf(org)
    const admits = {
      ...kinds[kind],
      ...(listed !== 'any' && { listed: listed.map(({ id }) => id) }),
    }
    const ticketType = { ...org.type, ...alwaysOnSale, admits }
    return call(
      event.updateTicketType,
      { orgSlug: org.slug, code: org.code, ticketTypeId: org.type.id, version, ticketType },
      { context },
    )
  }

  const listOf = async (org: Org, context?: ORPCContext) =>
    (await typeOf(org, context)).admits.listed?.sort()
  const ids = (...sessions: Session[]) => sessions.map(({ id }) => id).sort()

  const changeSession = (org: Org, { id: sessionId, ...session }: Session, change: object) =>
    call(
      event.updateSession,
      {
        orgSlug: org.slug,
        code: org.code,
        sessionId,
        version: session.version,
        session: { ...session, performerIds: [], ...change },
      },
      { context: org.owner },
    )

  it.each(refusals('FORBIDDEN'))('as %s: is refused with %s', async (caller, refusal) => {
    const org = await orgWithListedTicket('the whole Event', 'any')
    const context = await contextOf(caller, org)

    const saved = save(org, 'the whole Event', [org.talk], context)

    if (refusal) await expect(saved).rejects.toMatchObject({ code: refusal })
    else await saved
    expect(await listOf(org)).toEqual(refusal ? undefined : ids(org.talk))
  })

  it.each(
    Object.keys(kinds) as Kind[],
  )('can be added, changed and dropped on a ticket for %s until it is sold, and staff see it', async (kind) => {
    const org = await orgWithListedTicket(kind, 'any')
    const staff = await contextOf('staff', org)

    await save(org, kind, [org.talk, org.talk, org.interviews])
    expect(await listOf(org, staff)).toEqual(ids(org.talk, org.interviews))
    await save(org, kind, [org.masterclass])
    expect(await listOf(org, staff)).toEqual(ids(org.masterclass))
    await save(org, kind, 'any')
    expect(await listOf(org, staff)).toBeUndefined()
  })

  it('has at least as many Sessions as the Buyer picks', async () => {
    const org = await orgWithListedTicket('the whole Event', 'any')
    const pickTwo = (listed: Session[]) =>
      addFreeTicketType(org, null, {
        admits: { kind: 'sessions', count: 2, listed: listed.map(({ id }) => id) },
      })

    await expect(pickTwo([org.talk])).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    await expect(pickTwo([org.talk, org.interviews])).resolves.toBeDefined()
  })

  it('can be given to a new Ticket Type', async () => {
    const org = await orgWithListedTicket('the whole Event', 'any')

    const added = await addFreeTicketType(org, null, {
      admits: { ...wholeEvent, listed: [org.talk.id] },
    })

    expect(added.admits).toEqual({ ...wholeEvent, listed: [org.talk.id] })
  })

  it.each(
    Object.keys(kinds) as Kind[],
  )('can only grow or be dropped once a ticket for %s has sold, also a cancelled one', async (kind) => {
    const org = await orgWithListedTicket(kind, ['talk'])
    const ada = await signedInPerson('Ada')
    await org.buy(ada, [org.talk])
    await cancelOwnTicket(ada, org.code)
    const refused = { code: 'TICKET_TYPE_ADMISSION_FIXED', defined: true }

    await expect(save(org, kind, [org.interviews])).rejects.toMatchObject(refused)
    await save(org, kind, [org.talk, org.interviews])
    await expect(save(org, kind, [org.talk])).rejects.toMatchObject(refused)
    expect(await listOf(org)).toEqual(ids(org.talk, org.interviews))
    await save(org, kind, 'any')
    await expect(save(org, kind, [org.talk, org.interviews])).rejects.toMatchObject(refused)
    expect(await listOf(org)).toBeUndefined()
  })

  it('refuses a Session open to everyone, of another Event or Org, or that is gone', async () => {
    const org = await orgWithListedTicket('the whole Event', ['talk'])
    const elsewhere = await orgWithListedTicket('the whole Event', 'any')
    const { shortCode: code } = await call(
      event.create,
      { orgSlug: org.slug, event: summit },
      { context: org.owner },
    )
    const siblings = await addSession({ ...org, code }, 'Sibling')

    for (const session of [org.lunch, elsewhere.talk, siblings, { id: 'gone' }]) {
      await expect(save(org, 'the whole Event', [org.talk, session])).rejects.toMatchObject({
        code: 'EVENT_CONFLICT',
      })
    }
    expect(await listOf(org)).toEqual(ids(org.talk))
  })

  it.each([
    ['opened to everyone', { entry: 'open' }],
    ['moved to a day the ticket isn’t for', { day: 3 }],
  ])('can keep a Session that %s, also once sold', async (_, change) => {
    const org = await orgWithListedTicket('some days', ['talk', 'interviews'])
    await org.buy(await signedInPerson('Ada'))
    await changeSession(org, org.interviews, change)

    await save(org, 'some days', [org.talk, org.interviews])

    expect(await listOf(org)).toEqual(ids(org.talk, org.interviews))
  })

  it('can be saved without a Session that was deleted after sales', async () => {
    const org = await orgWithListedTicket('the whole Event', ['talk', 'interviews'])
    await org.buy(await signedInPerson('Ada'))
    await deleteSession(org, org.interviews)

    await save(org, 'the whole Event', [org.talk])

    expect(await listOf(org)).toEqual(ids(org.talk))
  })
})

describe('an Order sent after the list changed', () => {
  /** A paid whole-Event ticket whose Buyer saw it cover the Sessions `seen`, any for null, before the list became `now`. */
  async function orderAfter(seen: Listed[] | null, now: Listed[] | 'any', picked?: Listed[]) {
    const org = await orgWithPaidTicketType({ endsAt: '2099-05-22T17:00', timeZone: 'UTC' })
    const sessions = {
      talk: await addSession(org, 'Talk'),
      interviews: await addSession(org, 'Interviews', { day: 2 }),
      lunch: await addSession(org, 'Lunch', { startsAt: '12:00', endsAt: '13:00', entry: 'open' }),
    }
    await showAgenda(org)
    const idsOf = (names: Listed[]) => names.map((name) => sessions[name])
    if (now !== 'any') await limitToSessions(org, org.paidTicketTypeId, idsOf(now))
    const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }
    const listed = seen && { listed: idsOf(seen).map(({ id }) => id) }
    const send = () =>
      register(buyer, org.code, org.paidTicketTypeId, {
        admits: { ...wholeEvent, ...listed },
        ...(picked && { sessions: idsOf(picked) }),
      })
    return { ...org, ...sessions, send }
  }

  it.each<[string, Listed[] | null, Listed[]]>([
    ['was set', null, ['talk', 'interviews']],
    ['lost a Session', ['talk', 'interviews'], ['talk']],
    ['swapped one', ['talk'], ['interviews']],
  ])('is refused when it %s, with nothing reserved or charged', async (_, seen, now) => {
    const org = await orderAfter(seen, now)

    await expect(org.send()).rejects.toMatchObject({ code: 'EVENT_CONFLICT', defined: true })
    expect(org.payments.checkouts).toEqual([])
    expect(await seatsOf(org)).toEqual([])
  })

  it.each<[string, Listed[], Listed[] | 'any']>([
    ['grew', ['talk'], ['talk', 'interviews']],
    ['became any', ['talk'], 'any'],
    ['stayed as it was', ['talk'], ['talk']],
  ])('goes through when it %s', async (_, seen, now) => {
    const org = await orderAfter(seen, now)

    await org.send()
    expect(org.payments.checkouts).toHaveLength(1)
  })

  it('is refused for a deleted Session only when the Buyer picked it', async () => {
    const both: Listed[] = ['talk', 'interviews']
    const picking = await orderAfter(both, both, both)
    await deleteSession(picking, picking.interviews)
    await expect(picking.send()).rejects.toMatchObject({ code: 'SESSION_NOT_OFFERED' })
    expect(picking.payments.checkouts).toEqual([])

    const other = await orderAfter(both, both, ['talk'])
    await deleteSession(other, other.interviews)
    await other.send()
    expect(other.payments.checkouts).toHaveLength(1)
  })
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
