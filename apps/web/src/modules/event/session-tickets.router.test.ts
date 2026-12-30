import { call } from '@orpc/server'
import type { Session } from '@venuta/core'
import type { Admission, SeenSession } from '@venuta/core/rules'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { contextOf, refusals, signedInPerson } from '#/testing/auth'
import {
  addSession,
  alwaysOnSale,
  buy,
  cancelOwnTicket,
  chosenCounts,
  moveToDay,
  onDays,
  orgWithPaidTicketType,
  type PublishedOrg,
  placeOrder,
  register,
  sessionsOnTickets,
  showAgenda,
  wholeEvent,
} from '#/testing/event'
import { event } from './event.router'

const picks = (count: number) => ({ kind: 'sessions', count }) as const

/** A shown three-day agenda, and a free and a paid ticket for `count` of its Sessions. */
async function orgWithSessionTickets(count: number) {
  const org = await orgWithPaidTicketType({ endsAt: '2099-05-22T17:00', timeZone: 'UTC' })
  const sessions = {
    pricing: await addSession(org, 'Pricing', { places: 1 }),
    interviews: await addSession(org, 'Interviews'),
    talk: await addSession(org, 'Talk', { day: 2 }),
    closing: await addSession(org, 'Closing', { day: 3 }),
    lunch: await addSession(org, 'Lunch', { startsAt: '12:00', endsAt: '13:00', entry: 'open' }),
  }
  await showAgenda(org)
  const types = await ticketTypes(org.owner, org)
  const [free, paid] = await Promise.all(
    [org.ticketTypeId, org.paidTicketTypeId].map((id) => {
      const type = types.find((each) => each.id === id)
      if (!type) throw new Error('No Ticket Type')
      return save(org.owner, org, type, picks(count))
    }),
  )
  if (!free || !paid) throw new Error('No Ticket Type')
  return { ...org, ...sessions, free, paid }
}

type Org = Awaited<ReturnType<typeof orgWithSessionTickets>>
type Type = Awaited<ReturnType<typeof ticketTypes>>[number]

function ticketTypes(context: ORPCContext, org: PublishedOrg) {
  return call(event.ticketTypes, { orgSlug: org.slug, code: org.code }, { context })
}

function save(context: ORPCContext, org: PublishedOrg, type: Type, admits: Admission<string>) {
  const { id: ticketTypeId, version } = type
  const ticketType = { ...type, ...alwaysOnSale, admits }
  return call(
    event.updateTicketType,
    { orgSlug: org.slug, code: org.code, ticketTypeId, version, ticketType },
    { context },
  )
}

function order(
  context: ORPCContext,
  org: Org,
  sessions: SeenSession[][] | undefined,
  { type = org.free, admits = type.admits as Admission<string> } = {},
) {
  return placeOrder(
    { ...context, payments: org.payments },
    {
      code: org.code,
      tickets: [{ ticketTypeId: type.id, admits, quantity: sessions?.length ?? 1, sessions }],
    },
  )
}

const seatsOf = (org: PublishedOrg) =>
  org.owner
    .getDb()
    .select()
    .from(schema.registration)
    .where(eq(schema.registration.eventId, org.id))

function updateSession(
  org: PublishedOrg,
  { performers: _, id: sessionId, version, ...session }: Session,
  change: Partial<Session>,
) {
  return call(
    event.updateSession,
    {
      orgSlug: org.slug,
      code: org.code,
      sessionId,
      version,
      session: { ...session, ...change },
    },
    { context: org.owner },
  )
}

async function expectNothingTaken(org: Org) {
  expect(await seatsOf(org)).toEqual([])
  expect(org.payments.checkouts).toHaveLength(0)
  expect(Object.values(await chosenCounts(org)).every((count) => count === 0)).toBe(true)
}

describe('the number of Sessions a Ticket Type admits to', () => {
  it.each(refusals('FORBIDDEN'))('as %s: a change is refused with %s', async (caller, refusal) => {
    const org = await orgWithSessionTickets(2)
    const context = await contextOf(caller, org)

    const saved = save(context, org, org.free, picks(20))

    if (refusal) await expect(saved).rejects.toMatchObject({ code: refusal })
    else await expect(saved).resolves.toMatchObject({ admits: picks(20) })
    const [free] = await ticketTypes(org.owner, org)
    expect(free?.admits).toEqual(picks(refusal ? 2 : 20))
  })

  it('is shown to staff', async () => {
    const org = await orgWithSessionTickets(3)

    const [free] = await ticketTypes(await contextOf('staff', org), org)

    expect(free?.admits).toEqual(picks(3))
  })

  it.each([0, 21, 1.5])('can’t be %s', async (count) => {
    const org = await orgWithSessionTickets(2)

    await expect(save(org.owner, org, org.free, picks(count))).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    })
  })

  it('and its kind stay once it has Registrations, also cancelled ones', async () => {
    const org = await orgWithSessionTickets(1)
    const ada = await signedInPerson('Ada')
    await order(ada, org, [[org.talk]])
    await cancelOwnTicket(ada, org.code)

    for (const admits of [picks(2), wholeEvent, onDays('2099-05-20')]) {
      await expect(save(org.owner, org, org.free, admits)).rejects.toMatchObject({
        code: 'TICKET_TYPE_ADMISSION_FIXED',
        defined: true,
      })
    }
    await expect(save(org.owner, org, org.free, picks(1))).resolves.toMatchObject({
      admits: picks(1),
    })
  })
})

describe('an Order of a ticket for a number of Sessions', () => {
  it('gives each ticket exactly those picked for it, of any day', async () => {
    const org = await orgWithSessionTickets(2)
    const ada = await signedInPerson('Ada')

    await order(ada, org, [
      [org.closing, org.pricing],
      [org.interviews, org.talk],
    ])

    expect((await sessionsOnTickets(ada, org)).sort()).toEqual([
      ['Interviews', 'Talk'],
      ['Pricing', 'Closing'],
    ])
  })

  it.each([
    ['none', () => undefined],
    ['an empty list', () => [[]]],
    ['one too few', (org: Org) => [[org.talk]]],
    ['one too many', (org: Org) => [[org.talk, org.pricing, org.closing]]],
    ['the same one twice', (org: Org) => [[org.talk, org.talk]]],
    ['one ticket short', (org: Org) => [[org.talk, org.closing], [org.talk]]],
  ])('is refused with %s, reserving nothing', async (_, chosen) => {
    const org = await orgWithSessionTickets(2)

    await expect(
      order(await signedInPerson('Ada'), org, chosen(org), { type: org.paid }),
    ).rejects.toMatchObject({ code: 'SESSION_COUNT_WRONG', defined: true })

    await expectNothingTaken(org)
  })

  it('is refused with an open Session, or one of another Event', async () => {
    const org = await orgWithSessionTickets(1)
    const other = await orgWithSessionTickets(1)
    const ada = await signedInPerson('Ada')

    for (const session of [org.lunch, other.talk]) {
      await expect(order(ada, org, [[session]])).rejects.toMatchObject({
        code: 'SESSION_NOT_OFFERED',
      })
    }
    await expectNothingTaken(org)
  })

  it('is refused once a picked Session is full, by its name', async () => {
    const org = await orgWithSessionTickets(1)
    await order(await signedInPerson('First'), org, [[org.pricing]])

    await expect(order(await signedInPerson('Ada'), org, [[org.pricing]])).rejects.toMatchObject({
      code: 'SESSION_FULL',
      message: expect.stringContaining('Pricing'),
    })
  })

  it('is refused when its number changed since the page loaded', async () => {
    const org = await orgWithSessionTickets(1)
    await save(org.owner, org, org.free, picks(2))

    await expect(
      order(await signedInPerson('Ada'), org, [[org.talk]], { admits: picks(1) }),
    ).rejects.toMatchObject({ code: 'EVENT_CONFLICT' })
  })

  it('is refused while the agenda is hidden', async () => {
    const org = await orgWithSessionTickets(1)
    await showAgenda(org, false)
    const ada = await signedInPerson('Ada')

    for (const chosen of [undefined, [[org.talk]]]) {
      await expect(order(ada, org, chosen)).rejects.toMatchObject({ code: 'AGENDA_HIDDEN' })
    }
    await expectNothingTaken(org)
  })

  it('that is paid again keeps its Sessions, also one moved since', async () => {
    const org = await orgWithSessionTickets(2)
    const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }
    await order(buyer, org, [[org.pricing, org.talk]], { type: org.paid })
    await updateSession(org, org.talk, { startsAt: '15:00', endsAt: '16:00' })

    await call(event.startCheckoutAgain, { code: org.code }, { context: buyer })

    expect(await chosenCounts(org)).toMatchObject({ Pricing: 1, Talk: 1, Closing: 0 })
  })
})

describe('an Order with a Session that moved since the page loaded', () => {
  const kinds: Record<string, (org: Org) => { type: Type; admits: Admission<string> }> = {
    'a number of Sessions': ({ paid }) => ({ type: paid, admits: picks(1) }),
    'the whole Event': ({ paid }) => ({ type: paid, admits: wholeEvent }),
    'some days': ({ paid }) => ({ type: paid, admits: onDays('2099-05-20', '2099-05-21') }),
  }
  const moves = {
    'to another time': { startsAt: '15:00', endsAt: '16:00' },
    'to another day': { day: 1 },
    'to a later end': { endsAt: '11:30' },
  }

  it.each(
    Object.keys(kinds).flatMap((kind) =>
      Object.entries(moves).map(([how, move]) => [kind, how, move] as const),
    ),
  )('is refused for %s when it moved %s, reserving nothing', async (kind, _, move) => {
    const org = await orgWithSessionTickets(1)
    const chosen = kinds[kind]?.(org)
    if (!chosen) throw new Error('No such ticket')
    const type = await save(org.owner, org, chosen.type, chosen.admits)
    await updateSession(org, org.talk, move)

    await expect(
      order(await signedInPerson('Ada'), org, [[org.talk]], { type, admits: chosen.admits }),
    ).rejects.toMatchObject({
      code: 'SESSION_MOVED',
      defined: true,
      message: expect.stringContaining('Talk'),
      data: { ticket: 1 },
    })
    await expectNothingTaken(org)
  })

  it('goes through when only its title, room or description changed', async () => {
    const org = await orgWithSessionTickets(1)
    await updateSession(org, org.talk, { title: 'Keynote', room: 'Hall B', description: 'New' })
    const ada = await signedInPerson('Ada')

    await order(ada, org, [[org.talk]])

    expect(await sessionsOnTickets(ada, org)).toEqual([['Keynote']])
  })

  it('goes through when it was sent without choices', async () => {
    const org = await orgWithSessionTickets(1)
    await save(org.owner, org, org.free, wholeEvent)
    await updateSession(org, org.talk, moves['to another time'])

    await expect(register(await signedInPerson('Ada'), org.code)).resolves.toBeDefined()
  })
})

describe('what the page says about a ticket for a number of Sessions', () => {
  async function salesOf(org: Org) {
    const [page, types] = await Promise.all([
      call(event.getPublished, { code: org.code }, { context: await signedInPerson('Visitor') }),
      ticketTypes(org.owner, org),
    ])
    const free = (all: { id: string; sales: { state: string } }[]) =>
      all.find(({ id }) => id === org.free.id)?.sales.state
    return { visitor: free(page.event.ticketTypes), organizer: free(types) }
  }
  const both = (state: string) => ({ visitor: state, organizer: state })

  it('is that the agenda is hidden', async () => {
    const org = await orgWithSessionTickets(1)
    expect(await salesOf(org)).toEqual(both('on_sale'))

    await showAgenda(org, false)

    expect(await salesOf(org)).toEqual(both('agenda_hidden'))
  })

  it('is that too few Sessions are left once one of its last fills up', async () => {
    const org = await orgWithSessionTickets(4)
    expect(await salesOf(org)).toEqual(both('on_sale'))

    await order(await signedInPerson('First'), org, [
      [org.pricing, org.interviews, org.talk, org.closing],
    ])

    expect(await salesOf(org)).toEqual(both('too_few_sessions'))
  })
})

describe('changing the Sessions of a ticket for a number of them', () => {
  async function held(count: number, chosen: (org: Org) => Session[]) {
    const org = await orgWithSessionTickets(count)
    const ada = await signedInPerson('Ada')
    await order(ada, org, [chosen(org)])
    const [seat] = await seatsOf(org)
    if (!seat) throw new Error('No seat')
    const change = async (sessions: Session[], caller: 'holder' | 'member' = 'holder') => {
      const [now] = await seatsOf(org)
      const input = {
        code: org.code,
        registrationId: seat.id,
        version: now?.version ?? 0,
        sessionIds: sessions.map(({ id }) => id),
      }
      return caller === 'holder'
        ? call(event.changeSessions, input, { context: ada })
        : call(
            event.changeAttendeeSessions,
            { ...input, orgSlug: org.slug },
            { context: org.owner },
          )
    }
    return { org, ada, seat, change }
  }

  it.each(['holder', 'member'] as const)('saves for a %s only with all of them', async (caller) => {
    const { org, ada, change } = await held(2, ({ pricing, talk }) => [pricing, talk])

    for (const sessions of [[], [org.talk], [org.pricing, org.talk, org.closing]]) {
      await expect(change(sessions, caller)).rejects.toMatchObject({
        code: 'SESSION_COUNT_WRONG',
        defined: true,
      })
    }
    expect(await sessionsOnTickets(ada, org)).toEqual([['Pricing', 'Talk']])

    await change([org.closing, org.talk], caller)
    expect(await sessionsOnTickets(ada, org)).toEqual([['Talk', 'Closing']])
  })

  it('keeps one that has started', async () => {
    const { org, ada, change } = await held(2, ({ pricing, closing }) => [pricing, closing])
    await moveToDay(org, 2)

    await expect(change([org.talk, org.closing])).rejects.toMatchObject({ code: 'SESSION_STARTED' })
    expect(await sessionsOnTickets(ada, org)).toEqual([['Pricing', 'Closing']])
  })

  it('may leave one short by a deleted Session short, but no shorter, or fill it again', async () => {
    const { org, ada, seat, change } = await held(2, ({ pricing, talk }) => [pricing, talk])
    await call(
      event.deleteSession,
      {
        orgSlug: org.slug,
        code: org.code,
        sessionId: org.pricing.id,
        version: org.pricing.version,
      },
      { context: org.owner },
    )
    const input = { code: org.code, registrationId: seat.id }
    await expect(call(event.sessionChoices, input, { context: ada })).resolves.toMatchObject({
      number: { least: 1, most: 2 },
    })

    await change([org.closing])
    await expect(change([])).rejects.toMatchObject({ code: 'SESSION_COUNT_WRONG' })
    await change([org.closing, org.talk])

    expect(await sessionsOnTickets(ada, org)).toEqual([['Talk', 'Closing']])
    await expect(change([org.closing])).rejects.toMatchObject({ code: 'SESSION_COUNT_WRONG' })
  })

  it('keeps counting a picked Session that opened to everyone', async () => {
    const { org, ada, change } = await held(1, ({ talk }) => [talk])
    await updateSession(org, org.talk, { entry: 'open' })

    await expect(change([org.talk, org.closing])).rejects.toMatchObject({
      code: 'SESSION_COUNT_WRONG',
    })
    expect(await sessionsOnTickets(ada, org)).toEqual([['Talk']])
  })
})

describe('the entrance', () => {
  async function arrival(count: number, chosen: (org: Org) => Session[]) {
    const org = await orgWithSessionTickets(count)
    await order(await signedInPerson('Ada'), org, [chosen(org)])
    const [seat] = await seatsOf(org)
    if (!seat) throw new Error('No seat')
    const scan = () =>
      call(
        event.checkInByCode,
        { orgSlug: org.slug, code: org.code, token: seat.checkInToken },
        { context: org.owner },
      )
    return { org, scan }
  }

  it('lets the ticket in on a day it has a Session, and shows that day’s in order', async () => {
    const { org, scan } = await arrival(3, ({ closing, pricing, interviews }) => [
      closing,
      pricing,
      interviews,
    ])
    await updateSession(org, org.pricing, { startsAt: '09:00', endsAt: '09:45' })
    await moveToDay(org, 1)

    expect((await scan()).admits).toMatchObject({
      kind: 'sessions',
      today: [
        { title: 'Pricing', startsAt: '09:00' },
        { title: 'Interviews', startsAt: '10:00' },
      ],
    })
  })

  it('refuses it on another day with the days it has', async () => {
    const { org, scan } = await arrival(2, ({ talk, closing }) => [talk, closing])
    await moveToDay(org, 0)
    const refused = scan()

    await expect(refused).rejects.toMatchObject({ code: 'TICKET_NOT_FOR_TODAY', defined: true })
    await expect(refused).rejects.toThrow(/This ticket is for \w+ .* and \w+ /)
  })

  it('refuses one that lost its only Session, and says it has none', async () => {
    const { org, scan } = await arrival(1, ({ talk }) => [talk])
    await call(
      event.deleteSession,
      { orgSlug: org.slug, code: org.code, sessionId: org.talk.id, version: org.talk.version },
      { context: org.owner },
    )
    await moveToDay(org, 2)

    await expect(scan()).rejects.toMatchObject({
      code: 'TICKET_NOT_FOR_TODAY',
      message: 'Not for today. This ticket has no Sessions.',
    })
  })
})

it('My tickets lists the Event with the Sessions on its ticket', async () => {
  const org = await orgWithSessionTickets(2)
  const ada = await signedInPerson('Ada')
  const buyer = { ...ada, payments: org.payments }
  await buy(
    buyer,
    { ...org, paidTicketTypeId: org.paid.id },
    {
      tickets: [
        {
          ticketTypeId: org.paid.id,
          admits: picks(2),
          quantity: 1,
          sessions: [[org.closing, org.pricing]],
        },
      ],
    },
  )

  const { items } = await call(event.listPersonal, { section: 'upcoming' }, { context: ada })

  expect(items).toMatchObject([
    {
      admits: picks(2),
      agendaShown: true,
      sessions: [
        { title: 'Pricing', day: 1 },
        { title: 'Closing', day: 3 },
      ],
    },
  ])
})
