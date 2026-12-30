import { call } from '@orpc/server'
import type { Session } from '@venuta/core'
import { InMemoryMailer } from '@venuta/core/testing'
import { describe, expect, it, vi } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { contextOf, onOwnConnection, signedInPerson } from '#/testing/auth'
import {
  addSession,
  buy,
  cancelOwnTicket,
  moveEvent,
  moveToDay,
  orderForOthers,
  orgWithDayTicket,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  type PublishedOrg,
  publish,
  register,
  showAgenda,
  summit,
} from '#/testing/event'
import { checkoutExpired, deliverStripeWebhook } from '#/testing/payments'
import { event } from './event.router'

function sessionsOf(org: PublishedOrg, context = org.owner) {
  return call(event.sessions, { orgSlug: org.slug, code: org.code }, { context })
}

/** How many chose each of the Event's Sessions, in agenda order. */
async function countsOf(org: PublishedOrg) {
  return (await sessionsOf(org)).map(({ title, chosenCount }) => [title, chosenCount])
}

/** The titles of the Sessions on each of the Person's tickets, as My tickets lists them. */
async function ticketsOf(context: ORPCContext, org: PublishedOrg) {
  const { tickets } = await call(event.getTickets, { code: org.code }, { context })
  return tickets.map(({ sessions }) => sessions.map(({ title }) => title))
}

/** Saves the Session `id` with `change`, from its current version. */
async function save(
  org: PublishedOrg,
  { id }: Session,
  change: Partial<Pick<Session, 'entry' | 'places'>>,
) {
  const current = (await sessionsOf(org)).find((session) => session.id === id)
  if (!current) throw new Error(`No Session ${id}`)
  const { version, performers, ...session } = current
  return call(
    event.updateSession,
    {
      orgSlug: org.slug,
      code: org.code,
      sessionId: id,
      version,
      session: { ...session, performerIds: performers.map((each) => each.id), ...change },
    },
    { context: org.owner },
  )
}

async function registerNew(org: PublishedOrg, ticketTypeId?: string, dates?: string[]) {
  const person = await signedInPerson('Ada')
  await register(person, org.code, ticketTypeId, { dates: dates ?? null })
  return person
}

describe('whether people choose a Session, and its limit', () => {
  it('are on and none for a new one, and staff see both and how many chose it', async () => {
    const org = await orgWithPublishedEvent()
    await addSession(org, 'Talk')
    await addSession(org, 'Workshop', { startsAt: '11:00', endsAt: '12:00', places: 24 })
    await addSession(org, 'Lunch', { startsAt: '12:00', endsAt: '13:00', entry: 'open' })
    await registerNew(org)

    expect(await sessionsOf(org, await contextOf('staff', org))).toMatchObject([
      { title: 'Talk', entry: 'chosen', places: null, chosenCount: 1 },
      { title: 'Workshop', entry: 'chosen', places: 24, chosenCount: 1 },
      { title: 'Lunch', entry: 'open', places: null, chosenCount: 0 },
    ])
  })

  it.each([0, 1.5, 1_000_001])('refuse a limit of %s', async (places) => {
    const org = await orgWithPublishedEvent()

    await expect(addSession(org, 'Talk', { places })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })

  it('refuse a limit below the number who chose it, saying how many did', async () => {
    const org = await orgWithPublishedEvent()
    const talk = await addSession(org, 'Talk')
    await registerNew(org)
    await registerNew(org)

    await expect(save(org, talk, { places: 1 })).rejects.toMatchObject({
      code: 'SESSION_LIMIT_BELOW_CHOSEN',
      defined: true,
      message: expect.stringContaining('2 already chose this Session'),
    })
    expect(await sessionsOf(org)).toEqual([{ ...talk, chosenCount: 2 }])

    await expect(save(org, talk, { places: 2 })).resolves.toMatchObject({
      places: 2,
      chosenCount: 2,
    })
  })

  it('keep everyone’s places when the limit is removed or choosing is turned off, and put back', async () => {
    const org = await orgWithPublishedEvent()
    const talk = await addSession(org, 'Talk', { places: 1 })
    await showAgenda(org)
    const ada = await registerNew(org)

    await save(org, talk, { places: null })
    expect(await ticketsOf(ada, org)).toEqual([['Talk']])

    // The limit of an open Session is dropped, not refused.
    const opened = await save(org, talk, { entry: 'open', places: 1 })
    expect(opened).toMatchObject({ entry: 'open', places: null })
    expect(await ticketsOf(ada, org)).toEqual([['Talk']])

    await expect(save(org, talk, { entry: 'chosen', places: 1 })).resolves.toMatchObject({
      places: 1,
      chosenCount: 1,
    })
    expect(await ticketsOf(ada, org)).toEqual([['Talk']])
  })

  it('give a Session added, or switched to chosen, after tickets were sold to nobody', async () => {
    const org = await orgWithPublishedEvent()
    const lunch = await addSession(org, 'Lunch', { entry: 'open' })
    await registerNew(org)

    await save(org, lunch, { entry: 'chosen' })
    await addSession(org, 'Workshop', { startsAt: '14:00', endsAt: '15:00' })

    expect(await countsOf(org)).toEqual([
      ['Lunch', 0],
      ['Workshop', 0],
    ])
  })
})

describe('the places a new ticket gets', () => {
  it('are in the Sessions its days cover that rival no other, with their day, times and room', async () => {
    const dates = ['2099-05-21']
    const org = await orgWithDayTicket(dates)
    await addSession(org, 'Friday')
    const workshop = await addSession(org, 'Workshop', { day: 2, room: 'Hall B' })
    await addSession(org, 'Lunch', { day: 2, startsAt: '12:00', endsAt: '13:00', entry: 'open' })
    await addSession(org, 'Panel', { day: 2, startsAt: '14:00', endsAt: '15:00' })
    await addSession(org, 'Demo', { day: 2, startsAt: '14:30', endsAt: '16:00' })
    await addSession(org, 'Closing', { day: 2, startsAt: '16:00', endsAt: '17:00' })
    await showAgenda(org)

    const whole = await registerNew(org)
    const day = await registerNew(org, org.dayTicket.id, dates)

    expect(await ticketsOf(whole, org)).toEqual([['Friday', 'Workshop', 'Closing']])
    expect(await ticketsOf(day, org)).toEqual([['Workshop', 'Closing']])
    const { tickets } = await call(event.getTickets, { code: org.code }, { context: day })
    expect(tickets[0]?.sessions[0]).toEqual({
      id: workshop.id,
      title: 'Workshop',
      day: 2,
      startsAt: '10:00',
      endsAt: '11:00',
      room: 'Hall B',
    })
  })

  it('leave out a full Session and one that has started, and the Order still goes through', async () => {
    const org = await orgWithPublishedEvent({ timeZone: 'UTC' })
    await addSession(org, 'Yesterday')
    await addSession(org, 'Full', { day: 3, places: 1 })
    await showAgenda(org)
    await registerNew(org)
    await moveToDay(org, 2)

    expect(await ticketsOf(await registerNew(org), org)).toEqual([[]])
    expect(await countsOf(org)).toEqual([
      ['Yesterday', 1],
      ['Full', 1],
    ])
  })

  it('are on none of a day ticket’s days that the Event was shortened by', async () => {
    const dates = ['2099-05-21', '2099-05-22']
    const org = await orgWithDayTicket(dates)
    await addSession(org, 'Workshop', { day: 2 })
    await addSession(org, 'Masterclass', { day: 3, places: 1 })
    await showAgenda(org)
    await moveEvent(org.owner, org.id, {
      startsAt: new Date('2099-05-20T09:00Z'),
      endsAt: new Date('2099-05-21T17:00Z'),
    })

    const ada = await registerNew(org, org.dayTicket.id, ['2099-05-21'])

    expect(await ticketsOf(ada, org)).toEqual([['Workshop']])
  })

  it('never put two tickets of one Order in the last place', async () => {
    const org = await orgWithPublishedEvent()
    await addSession(org, 'Workshop', { places: 1 })
    await showAgenda(org)
    const ada = await signedInPerson('Ada')

    const tickets = [{ ticketTypeId: org.ticketTypeId, dates: null, quantity: 2 }]
    await call(event.register, { code: org.code, tickets }, { context: ada })

    expect(await ticketsOf(ada, org)).toEqual([['Workshop'], []])
  })

  it('go to one of two Orders that want the last one at once', async () => {
    const org = await orgWithPublishedEvent()
    await addSession(org, 'Workshop', { places: 1 })
    await showAgenda(org)
    const [ada, bob] = await Promise.all([signedInPerson('Ada'), signedInPerson('Bob')])

    await Promise.all([register(ada, org.code), register(onOwnConnection(bob), org.code)])

    const both = [await ticketsOf(ada, org), await ticketsOf(bob, org)]
    expect(both.flat().sort()).toEqual([[], ['Workshop']])
    expect(await countsOf(org)).toEqual([['Workshop', 1]])
  })

  it('are free again once it is cancelled, and gone from My tickets', async () => {
    const org = await orgWithPublishedEvent()
    await addSession(org, 'Workshop', { places: 1 })
    await showAgenda(org)
    const ada = await registerNew(org)

    await cancelOwnTicket(ada, org.code)

    expect(await countsOf(org)).toEqual([['Workshop', 0]])
    expect(await ticketsOf(ada, org)).toEqual([[]])
    expect(await ticketsOf(await registerNew(org), org)).toEqual([['Workshop']])
  })
})

describe('the places of an unpaid Order', () => {
  /** A Buyer who left the Checkout that holds the last place in a workshop unpaid. */
  async function holdingLastPlace() {
    const org = await orgWithPaidTicketType()
    const workshop = await addSession(org, 'Workshop', { places: 1 })
    await showAgenda(org)
    const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }
    const { checkoutId } = await buy(buyer, org)
    const expire = () =>
      deliverStripeWebhook(checkoutExpired(org.accountId, checkoutId), new InMemoryMailer())
    const payAgain = () => call(event.startCheckoutAgain, { code: org.code }, { context: buyer })
    return { org, workshop, expire, payAgain }
  }

  it('are held while it is pending, and free once its Checkout expires', async () => {
    const { org, expire } = await holdingLastPlace()
    expect(await countsOf(org)).toEqual([['Workshop', 1]])
    expect(await ticketsOf(await registerNew(org), org)).toEqual([[]])

    await expire()

    expect(await countsOf(org)).toEqual([['Workshop', 0]])
    expect(await ticketsOf(await registerNew(org), org)).toEqual([['Workshop']])
  })

  it('are the same after paying again, also the last one, one now open and none added since', async () => {
    const { org, workshop, payAgain } = await holdingLastPlace()
    await addSession(org, 'Added since', { startsAt: '14:00', endsAt: '15:00' })
    const kept = [
      ['Workshop', 1],
      ['Added since', 0],
    ]

    await payAgain()
    expect(await countsOf(org)).toEqual(kept)

    await save(org, workshop, { entry: 'open' })
    await payAgain()
    expect(await countsOf(org)).toEqual(kept)
  })

  it('leave out one that someone took after the hold expired, while paying again', async () => {
    const { org, expire, payAgain } = await holdingLastPlace()
    const expireCheckout = org.payments.expireCheckout.bind(org.payments)
    let taken: string[][] = []
    vi.spyOn(org.payments, 'expireCheckout').mockImplementationOnce(async (...checkout) => {
      const expired = await expireCheckout(...checkout)
      await expire()
      taken = await ticketsOf(await registerNew(org), org)
      return expired
    })

    await expect(payAgain()).resolves.toBeDefined()

    expect(taken).toEqual([['Workshop']])
    expect(await countsOf(org)).toEqual([['Workshop', 1]])
  })
})

describe('who reads the Sessions on a ticket', () => {
  it('is nobody while the agenda is hidden', async () => {
    const org = await orgWithPublishedEvent()
    await addSession(org, 'Workshop')
    const ada = await registerNew(org)
    expect(await ticketsOf(ada, org)).toEqual([[]])

    await showAgenda(org)
    expect(await ticketsOf(ada, org)).toEqual([['Workshop']])

    await showAgenda(org, false)
    expect(await ticketsOf(ada, org)).toEqual([[]])
  })

  it('is its Buyer and whoever claimed it, each for the tickets they see', async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    await addSession(org, 'Workshop', { places: 2 })
    await showAgenda(org)

    const { buyer, attendee } = await orderForOthers(org)

    expect(await ticketsOf(buyer, org)).toEqual([['Workshop'], ['Workshop'], []])
    expect(await ticketsOf(attendee, org)).toEqual([['Workshop']])
    expect(await ticketsOf(await signedInPerson('Stranger'), org)).toEqual([])
  })

  /** Another Published Event of the same Org. */
  async function secondEvent(org: PublishedOrg): Promise<PublishedOrg> {
    const created = await call(
      event.create,
      { orgSlug: org.slug, event: { ...summit, title: 'Second' } },
      { context: org.owner },
    )
    const current = await publish(org.owner, org.slug, created)
    return { ...org, created, current, code: created.shortCode, id: created.id }
  }

  it.each([
    ['another Event of the Org', secondEvent],
    ['another Org', () => orgWithPublishedEvent()],
  ])('never mixes in or changes the Sessions of %s', async (_, arrange) => {
    const org = await orgWithPublishedEvent()
    const mine = await addSession(org, 'Mine')
    await showAgenda(org)
    const other = await arrange(org)
    const theirs = await addSession(other, 'Theirs', { places: 1 })
    await showAgenda(other)

    const ada = await registerNew(org)

    expect(await ticketsOf(ada, org)).toEqual([['Mine']])
    expect(await sessionsOf(other)).toEqual([theirs])
    const change = { ...mine, performerIds: [], places: 5 }
    await expect(
      call(
        event.updateSession,
        { orgSlug: other.slug, code: other.code, sessionId: mine.id, version: 0, session: change },
        { context: other.owner },
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await sessionsOf(org)).toEqual([{ ...mine, chosenCount: 1 }])
  })
})
