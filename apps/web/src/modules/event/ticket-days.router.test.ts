import { call } from '@orpc/server'
import type { OrderTickets } from '@venuta/core'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { contextOf, emailOf, ownedOrg, refusals, signedInPerson } from '#/testing/auth'
import {
  alwaysOnSale,
  buy,
  cancelOwnTicket,
  moveEvent,
  moveToDay,
  onDays,
  orgWithDayTicket,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  placeOrder,
  register,
  summit,
  wholeEvent,
} from '#/testing/event'
import { event } from './event.router'
import { formatDay } from './wall-clock'

type Org = Awaited<ReturnType<typeof orgWithDayTicket>>

const [first, second, third] = ['2099-05-20', '2099-05-21', '2099-05-22'] as const

function save(context: ORPCContext, org: Org, dates: string[] | null, { version } = org.dayTicket) {
  const admits = dates ? onDays(...dates) : wholeEvent
  const ticketType = { ...org.dayTicket, ...alwaysOnSale, admits }
  return call(
    event.updateTicketType,
    { orgSlug: org.slug, code: org.code, ticketTypeId: org.dayTicket.id, version, ticketType },
    { context },
  )
}

async function daysOf(context: ORPCContext, org: Org) {
  const listed = await call(event.ticketTypes, { orgSlug: org.slug, code: org.code }, { context })
  const admits = listed.find(({ id }) => id === org.dayTicket.id)?.admits
  return admits?.kind === 'days' ? admits.days : admits
}

/** A day ticket for `dates`, held by Ada. */
async function held(dates: string[]) {
  const org = await orgWithDayTicket(dates)
  const ada = await signedInPerson('Ada')
  await register(ada, org.code, org.dayTicket.id, { admits: onDays(...dates) })
  return { org, ada, seat: await seatOf(org) }
}

async function seatOf(org: { owner: ORPCContext; id: string }) {
  const [seat] = await org.owner
    .getDb()
    .select()
    .from(schema.registration)
    .where(eq(schema.registration.eventId, org.id))
  if (!seat) throw new Error('No seat')
  return seat
}

describe('the days a Ticket Type admits to', () => {
  it('are set, changed and cleared while nobody has registered', async () => {
    const org = await orgWithDayTicket([third, first])
    expect(await daysOf(org.owner, org)).toEqual([1, 3])

    const changed = await save(org.owner, org, [second])
    expect(changed).toMatchObject({ admits: { kind: 'days', days: [2] }, hasRegistrations: false })
    const cleared = await save(org.owner, org, null, changed)

    expect(cleared.admits).toEqual(wholeEvent)
    expect(await daysOf(org.owner, org)).toEqual(wholeEvent)
  })

  it.each(refusals('FORBIDDEN'))('as %s: a change is refused with %s', async (caller, refusal) => {
    const org = await orgWithDayTicket([first])
    const context = await contextOf(caller, org)

    const saved = save(context, org, [second])

    if (refusal) await expect(saved).rejects.toMatchObject({ code: refusal })
    else await expect(saved).resolves.toMatchObject({ admits: { kind: 'days', days: [2] } })
    expect(await daysOf(org.owner, org)).toEqual([refusal ? 1 : 2])
  })

  it('are shown to staff', async () => {
    const org = await orgWithDayTicket([second])

    expect(await daysOf(await contextOf('staff', org), org)).toEqual([2])
  })

  it.each([
    ['none', [], 'BAD_REQUEST'],
    ['one after the Event', [first, '2099-05-23'], 'EVENT_CONFLICT'],
    ['one before the Event', ['2099-05-19'], 'EVENT_CONFLICT'],
  ])('refuses %s', async (_, dates, code) => {
    const org = await orgWithDayTicket([second])

    await expect(save(org.owner, org, dates)).rejects.toMatchObject({ code })
    await expect(orgWithDayTicket(dates)).rejects.toMatchObject({ code })

    expect(await daysOf(org.owner, org)).toEqual([2])
  })

  it('can only be added to once it has Registrations, also cancelled ones', async () => {
    const { org, ada } = await held([second])
    await cancelOwnTicket(ada, org.code)

    for (const dates of [null, [third]]) {
      await expect(save(org.owner, org, dates)).rejects.toMatchObject({
        code: 'TICKET_TYPE_ADMISSION_FIXED',
        defined: true,
      })
    }
    expect(await daysOf(org.owner, org)).toEqual([2])

    await expect(save(org.owner, org, [second, third])).resolves.toMatchObject({
      admits: { kind: 'days', days: [2, 3] },
      hasRegistrations: true,
    })
  })

  it('can’t replace the whole Event once it has Registrations', async () => {
    const org = await orgWithDayTicket([second])
    const whole = await save(org.owner, org, null)
    await register(await signedInPerson('Ada'), org.code, org.dayTicket.id)

    await expect(save(org.owner, org, [first, second, third], whole)).rejects.toMatchObject({
      code: 'TICKET_TYPE_ADMISSION_FIXED',
    })
  })

  it('stay with a Ticket Type whose Event was shortened, which can still be edited', async () => {
    const { org } = await held([second, third])
    await moveEvent(org.owner, org.id, {
      startsAt: new Date('2099-05-20T09:00Z'),
      endsAt: new Date('2099-05-21T17:00Z'),
    })

    await expect(save(org.owner, org, [second, third])).resolves.toMatchObject({
      admits: { kind: 'days', days: [2, 3] },
    })
  })
})

describe('an Order for the whole Event', () => {
  it.each([
    'free',
    'paid',
  ])('refuses a %s ticket when only the start or end changed', async (kind) => {
    const org = await orgWithPaidTicketType()
    const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }
    const ticketTypeId = kind === 'free' ? org.ticketTypeId : org.paidTicketTypeId
    const tickets = [{ ticketTypeId, quantity: 1, admits: wholeEvent }]
    const times = { startsAt: '2099-05-20T06:00:00.000Z', endsAt: '2099-05-20T14:00:00.000Z' }

    for (const changed of [
      { startsAt: '2099-05-20T06:10:00.000Z' },
      { endsAt: '2099-05-20T13:50:00.000Z' },
    ]) {
      const input = { code: org.code, tickets, times: { ...times, ...changed } }
      await expect(call(event.register, input, { context: buyer })).rejects.toMatchObject({
        code: 'EVENT_CONFLICT',
      })
    }
    await expect(seatOf(org)).rejects.toThrow('No seat')
    expect(org.payments.checkouts).toHaveLength(0)
  })
})

describe('a day ticket’s sales', () => {
  it('have ended once its last day has, while the whole Event stays on sale', async () => {
    const org = await orgWithDayTicket([first])
    await moveToDay(org, 3)
    const ada = await signedInPerson('Ada')

    await expect(register(ada, org.code, org.dayTicket.id)).rejects.toMatchObject({
      code: 'TICKET_SALES_ENDED',
      message: 'Sales of Day ticket have ended.',
    })

    const shown = await call(event.getPublished, { code: org.code }, { context: ada })
    expect(shown.event.ticketTypes.map(({ sales }) => sales.state)).toEqual(['on_sale', 'ended'])
    await expect(register(ada, org.code, org.ticketTypeId)).resolves.toBeDefined()
  })

  it('go on while one of its days is left', async () => {
    const org = await orgWithDayTicket([first, third])
    await moveToDay(org, 3)

    const dates = [-2, 0].map((inDays) =>
      new Date(Date.now() + inDays * 86_400_000).toISOString().slice(0, 10),
    )
    await expect(order(org, dates)).resolves.toBeDefined()
  })

  const order = async (org: Org, dates: string[] | null) =>
    placeOrder(await signedInPerson('Ada'), {
      code: org.code,
      tickets: [
        {
          ticketTypeId: org.dayTicket.id,
          admits: dates ? onDays(...dates) : wholeEvent,
          quantity: 1,
        },
      ],
    })

  const lost: Record<string, (org: Org) => Promise<unknown>> = {
    'the Ticket Type was changed to other days': (org) => save(org.owner, org, [third]),
    'the Event was shortened': (org) =>
      moveEvent(org.owner, org.id, {
        startsAt: new Date('2099-05-20T09:00Z'),
        endsAt: new Date('2099-05-21T17:00Z'),
      }),
    'the Event was moved': (org) =>
      moveEvent(org.owner, org.id, {
        startsAt: new Date('2099-06-20T09:00Z'),
        endsAt: new Date('2099-06-22T17:00Z'),
      }),
  }

  it.each(Object.keys(lost))('refuse an Order once %s, reserving nothing', async (what) => {
    const org = await orgWithDayTicket([second, third])
    await lost[what]?.(org)

    await expect(order(org, [second, third])).rejects.toMatchObject({
      code: 'EVENT_CONFLICT',
      defined: true,
    })
    await expect(seatOf(org)).rejects.toThrow('No seat')
  })

  it('refuse an Order for the whole Event once it is for some days, but not one that gained a day', async () => {
    const org = await orgWithDayTicket([second, third])

    await expect(order(org, null)).rejects.toMatchObject({ code: 'EVENT_CONFLICT' })
    await expect(order(org, [second])).resolves.toBeDefined()
  })

  it('refuse an Order that doesn’t say what its Buyer saw it admit to', async () => {
    const org = await orgWithDayTicket([first])
    const tickets = [{ ticketTypeId: org.dayTicket.id, quantity: 1 }] as unknown as OrderTickets

    await expect(placeOrder(org.owner, { code: org.code, tickets })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    })
    await expect(seatOf(org)).rejects.toThrow('No seat')
  })

  it('tell the Buyer when a held day is dropped and keep Checkout open', async () => {
    const org = await orgWithPaidTicketType({ endsAt: '2099-05-22T17:00', timeZone: 'UTC' })
    const buyer = await signedInPerson('Buyer')
    const [, paid] = await call(
      event.ticketTypes,
      { orgSlug: org.slug, code: org.code },
      { context: org.owner },
    )
    if (!paid) throw new Error('No paid Ticket Type')
    await save(org.owner, { ...org, dayTicket: paid }, [third])
    const checkout = await buy(buyer, org, {
      tickets: [{ ticketTypeId: paid.id, admits: onDays(third), quantity: 1 }],
    })

    await call(
      event.update,
      {
        orgSlug: org.slug,
        code: org.code,
        version: org.current.version,
        event: { ...summit, timeZone: 'UTC' },
      },
      { context: org.owner },
    )

    expect(org.mailer.sent.map(({ to }) => to)).toEqual([[{ email: await emailOf(buyer) }]])
    expect(org.mailer.sent[0]?.text).toContain('22 May 2099')
    expect(checkout.status).toBe('open')
  })

  it('refuse starting an unpaid Checkout again after its last day', async () => {
    const org = await orgWithPaidTicketType({ endsAt: '2099-05-22T17:00', timeZone: 'UTC' })
    const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }
    const [, paid] = await call(
      event.ticketTypes,
      { orgSlug: org.slug, code: org.code },
      { context: org.owner },
    )
    if (!paid) throw new Error('No paid Ticket Type')
    await save(org.owner, { ...org, dayTicket: paid }, [first])
    await buy(buyer, org, {
      tickets: [{ ticketTypeId: paid.id, admits: onDays(first), quantity: 1 }],
    })
    await moveToDay(org, 3)

    await expect(
      call(event.startCheckoutAgain, { code: org.code }, { context: buyer }),
    ).rejects.toMatchObject({ code: 'TICKET_SALES_ENDED' })
  })
})

describe('Check-in with a day ticket', () => {
  const ways = {
    'by its code': (org: Org, seat: Awaited<ReturnType<typeof seatOf>>) =>
      call(
        event.checkInByCode,
        { orgSlug: org.slug, code: org.code, token: seat.checkInToken },
        { context: org.owner },
      ),
    'by hand': (org: Org, { id, version }: Awaited<ReturnType<typeof seatOf>>) =>
      call(
        event.checkIn,
        { orgSlug: org.slug, code: org.code, registrationId: id, version },
        { context: org.owner },
      ),
  }
  const eachWay = it.each(Object.keys(ways) as (keyof typeof ways)[])

  eachWay('%s on another day is refused with its days, checking nobody in', async (way) => {
    const { org, seat } = await held([first, third])
    await moveToDay(org, 0)
    const shown = (inDays: number) =>
      formatDay(new Date(Date.now() + inDays * 86_400_000).toISOString().slice(0, 10), 'short')

    await expect(ways[way](org, seat)).rejects.toMatchObject({
      code: 'TICKET_NOT_FOR_TODAY',
      defined: true,
      message: expect.stringContaining(`${shown(1)} and ${shown(3)}`),
    })

    expect(await seatOf(org)).toEqual(seat)
  })

  eachWay('%s on its day checks it in, and answers with that time on a later one', async (way) => {
    const { org, seat } = await held([second])
    await moveToDay(org, 2)

    const admitted = await ways[way](org, seat)
    expect(admitted).toMatchObject({ alreadyCheckedIn: false })

    // Its day comes two days from now.
    await moveToDay(org, 0)
    expect(await ways[way](org, seat)).toMatchObject({
      alreadyCheckedIn: true,
      checkedInAt: admitted.checkedInAt,
    })
  })

  it('names its dates when scanned', async () => {
    const { org, seat } = await held([second, third])
    await moveToDay(org, 2)
    const today = new Date()
    const tomorrow = new Date(today.getTime() + 86_400_000)

    expect(await ways['by its code'](org, seat)).toMatchObject({
      admits: onDays(...[today, tomorrow].map((at) => at.toISOString().slice(0, 10))),
    })
  })

  it('never refuses a ticket for the whole Event for the day', async () => {
    const org = await orgWithPublishedEvent({ endsAt: '2099-05-22T17:00' })
    await register(await signedInPerson('Ada'), org.code)
    const { checkInToken: token } = await seatOf(org)

    await expect(
      call(
        event.checkInByCode,
        { orgSlug: org.slug, code: org.code, token },
        {
          context: org.owner,
        },
      ),
    ).resolves.toMatchObject({ admits: wholeEvent, alreadyCheckedIn: false })
  })

  it('tells another Org nothing about its days', async () => {
    const { org, seat } = await held([second])
    const stranger = await ownedOrg()

    await expect(
      call(
        event.checkInByCode,
        { orgSlug: stranger.slug, code: org.code, token: seat.checkInToken },
        { context: stranger.owner },
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})
