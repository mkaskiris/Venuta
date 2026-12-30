import { call } from '@orpc/server'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { onOwnConnection, signedInPerson } from '#/testing/auth'
import {
  addSession,
  moveToDay,
  orgWithDayTicket,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  type PublishedOrg,
  placeOrder,
  register,
  showAgenda,
} from '#/testing/event'
import { event } from './event.router'

async function ticketsOf(context: ORPCContext, org: PublishedOrg) {
  const { tickets } = await call(event.getTickets, { code: org.code }, { context })
  return tickets.map(({ sessions }) => sessions.map(({ title }) => title))
}

async function countsOf(org: PublishedOrg) {
  const sessions = await call(
    event.sessions,
    { orgSlug: org.slug, code: org.code },
    { context: org.owner },
  )
  return Object.fromEntries(sessions.map(({ title, chosenCount }) => [title, chosenCount]))
}

/** Two workshops at the same time, one with a single place, and a talk later. */
async function addWorkshops(org: PublishedOrg) {
  const pricing = await addSession(org, 'Pricing', { places: 1 })
  const interviews = await addSession(org, 'Interviews')
  const talk = await addSession(org, 'Talk', { startsAt: '14:00', endsAt: '15:00' })
  await showAgenda(org)
  return { pricing, interviews, talk }
}

/** An Order of a whole-Event ticket, a paid one if the Org sells any, for each list of Sessions, or one with the automatic ones. */
function order(
  context: ORPCContext,
  org: PublishedOrg & { paidTicketTypeId?: string },
  sessionIds?: string[][],
) {
  const quantity = sessionIds?.length ?? 1
  const ticketTypeId = org.paidTicketTypeId ?? org.ticketTypeId
  return placeOrder(context, {
    code: org.code,
    tickets: [{ ticketTypeId, dates: null, quantity, sessionIds }],
  })
}

function registrationsOf(org: PublishedOrg) {
  return org.owner
    .getDb()
    .select({ id: schema.registration.id })
    .from(schema.registration)
    .where(eq(schema.registration.eventId, org.id))
}

describe('the Sessions an Order is placed with', () => {
  it('are exactly those chosen for each ticket, without an automatic one left out', async () => {
    const org = await orgWithPublishedEvent()
    const { pricing, interviews, talk } = await addWorkshops(org)
    const ada = await signedInPerson('Ada')

    await order(ada, org, [[pricing.id], [], [talk.id, interviews.id]])

    expect((await ticketsOf(ada, org)).sort()).toEqual([[], ['Interviews', 'Talk'], ['Pricing']])
  })

  it('are the automatic ones when it says nothing', async () => {
    const org = await orgWithPublishedEvent()
    await addWorkshops(org)
    const ada = await signedInPerson('Ada')

    await order(ada, org)

    expect(await ticketsOf(ada, org)).toEqual([['Talk']])
  })

  it('are held by an unpaid Order, and kept when it is paid again', async () => {
    const org = await orgWithPaidTicketType()
    const { pricing } = await addWorkshops(org)
    const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }

    await order(buyer, org, [[pricing.id]])
    expect(await countsOf(org)).toEqual({ Pricing: 1, Interviews: 0, Talk: 0 })

    await call(event.startCheckoutAgain, { code: org.code }, { context: buyer })
    expect(await countsOf(org)).toEqual({ Pricing: 1, Interviews: 0, Talk: 0 })
  })

  it('must name as many tickets as the line has', async () => {
    const org = await orgWithPublishedEvent()
    const { talk } = await addWorkshops(org)
    const tickets = [
      { ticketTypeId: org.ticketTypeId, dates: null, quantity: 2, sessionIds: [[talk.id]] },
    ]

    await expect(
      placeOrder(await signedInPerson('Ada'), { code: org.code, tickets }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })
})

describe('an Order is refused, with nothing reserved or charged,', () => {
  it('when a chosen Session filled up, by its name and ticket', async () => {
    const org = await orgWithPaidTicketType()
    const { pricing, talk } = await addWorkshops(org)
    const other = { ...(await signedInPerson('Other')), payments: org.payments }
    await order(other, org, [[pricing.id]])
    const [checkouts, held] = [org.payments.checkouts.length, await registrationsOf(org)]
    const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }

    await expect(order(buyer, org, [[talk.id], [pricing.id]])).rejects.toMatchObject({
      code: 'SESSION_FULL',
      defined: true,
      message: expect.stringContaining('Pricing'),
      data: { ticket: 2 },
    })

    expect(org.payments.checkouts).toHaveLength(checkouts)
    expect(await registrationsOf(org)).toEqual(held)
    expect(await countsOf(org)).toEqual({ Pricing: 1, Interviews: 0, Talk: 0 })
  })

  it('when two of its own tickets want the last place', async () => {
    const org = await orgWithPublishedEvent()
    const { pricing } = await addWorkshops(org)
    const ada = await signedInPerson('Ada')

    await expect(order(ada, org, [[pricing.id], [pricing.id]])).rejects.toMatchObject({
      code: 'SESSION_FULL',
      data: { ticket: 2 },
    })
    expect(await registrationsOf(org)).toEqual([])
  })

  it('for one of two that want the last place at once', async () => {
    const org = await orgWithPublishedEvent()
    const { pricing } = await addWorkshops(org)
    const [ada, bob] = await Promise.all([signedInPerson('Ada'), signedInPerson('Bob')])

    const results = await Promise.allSettled([
      order(ada, org, [[pricing.id]]),
      order(onOwnConnection(bob), org, [[pricing.id]]),
    ])

    expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(await registrationsOf(org)).toHaveLength(1)
  })

  it('when a chosen Session started, by its name', async () => {
    const org = await orgWithPublishedEvent({ timeZone: 'UTC' })
    const { interviews } = await addWorkshops(org)
    await moveToDay(org, 2)

    await expect(order(await signedInPerson('Ada'), org, [[interviews.id]])).rejects.toMatchObject({
      code: 'SESSION_STARTED',
      message: expect.stringContaining('Interviews'),
    })
  })

  it('when the ticket can’t have the Session: another day, open to all, another Org’s or gone', async () => {
    const dates = ['2099-05-21']
    const org = await orgWithDayTicket(dates)
    const friday = await addSession(org, 'Friday')
    const lunch = await addSession(org, 'Lunch', { day: 2, entry: 'open' })
    await showAgenda(org)
    const elsewhere = await orgWithPublishedEvent()
    const foreign = await addSession(elsewhere, 'Foreign')
    const ada = await signedInPerson('Ada')

    for (const id of [friday.id, lunch.id, foreign.id, 'gone']) {
      const tickets = [{ ticketTypeId: org.dayTicket.id, dates, quantity: 1, sessionIds: [[id]] }]
      await expect(placeOrder(ada, { code: org.code, tickets })).rejects.toMatchObject({
        code: 'SESSION_NOT_OFFERED',
        data: { ticket: 1 },
      })
    }
    expect(await registrationsOf(org)).toEqual([])
  })

  it('when the agenda was hidden since, and goes through without choices', async () => {
    const org = await orgWithPublishedEvent()
    const { pricing } = await addWorkshops(org)
    await showAgenda(org, false)
    const ada = await signedInPerson('Ada')

    for (const chosen of [[pricing.id], []]) {
      await expect(order(ada, org, [chosen])).rejects.toMatchObject({ code: 'AGENDA_HIDDEN' })
    }

    await register(ada, org.code)
    expect(await countsOf(org)).toEqual({ Pricing: 0, Interviews: 0, Talk: 1 })
  })
})
