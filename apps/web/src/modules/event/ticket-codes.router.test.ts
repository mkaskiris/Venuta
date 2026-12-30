import { call } from '@orpc/server'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { contextOf, signedInPerson } from '#/testing/auth'
import {
  buy,
  cancelEvent,
  cancelOwnTicket,
  moveEvent,
  orderForOthers,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  type PublishedEventInput,
  past,
  placeOrder,
  register,
  versionOf,
  wholeEvent,
} from '#/testing/event'
import { event } from './event.router'

function codesOf(context: ORPCContext, code: string) {
  return call(event.ticketCodes, { code }, { context })
}

/** The Event's stored seats, each with its current code, by Attendee name. */
async function seatsOf(context: ORPCContext, eventId: string) {
  const rows = await context
    .getDb()
    .select({
      id: schema.registration.id,
      attendeeName: schema.registration.attendeeName,
      checkInToken: schema.registration.checkInToken,
    })
    .from(schema.registration)
    .where(eq(schema.registration.eventId, eventId))
  return {
    all: rows.map(({ id, checkInToken }) => ({ id, checkInToken })),
    named: (...names: string[]) =>
      names.map((name) => {
        const seat = rows.find((row) => row.attendeeName === name)
        if (!seat) throw new Error(`No seat for ${name}`)
        return { id: seat.id, checkInToken: seat.checkInToken }
      }),
  }
}

/** Ada's active seat at a Published in-person Event, unless `input` says otherwise. */
async function adasSeat(input: PublishedEventInput = {}) {
  const org = await orgWithPublishedEvent(input)
  const ada = await signedInPerson('Ada')
  await register(ada, org.code)
  return { org, ada }
}

describe('event.ticketCodes', () => {
  it("gives the Buyer their own and unclaimed seats' codes, and a claimant only their own", async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const { buyer, attendee } = await orderForOthers(org)

    const bought = await codesOf(buyer, org.code)
    const claimed = await codesOf(attendee, org.code)

    const seats = await seatsOf(org.owner, org.id)
    expect(bought).toHaveLength(2)
    expect(bought).toEqual(expect.arrayContaining(seats.named('Ada', 'Lin')))
    expect(claimed).toEqual(seats.named('Grace'))
  })

  it("gives the Buyer a distinct code for each of a group's unnamed seats", async () => {
    const org = await orgWithPublishedEvent()
    const buyer = await signedInPerson('Ada')
    const tickets = [{ ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 3 }]
    await placeOrder(buyer, { code: org.code, tickets })

    const codes = await codesOf(buyer, org.code)

    expect(codes).toHaveLength(3)
    expect(codes).toEqual(expect.arrayContaining((await seatsOf(org.owner, org.id)).all))
    expect(new Set(codes.map((code) => code.checkInToken)).size).toBe(3)
  })

  const seats = {
    'a started Event before its end': [
      1,
      async () => {
        const arranged = await adasSeat()
        const started = { startsAt: past.startsAt, endsAt: new Date('2099-05-20T17:00:00Z') }
        await moveEvent(arranged.org.owner, arranged.org.id, started)
        return arranged
      },
    ],
    'a pending seat': [
      0,
      async () => {
        const org = await orgWithPaidTicketType()
        const ada = await signedInPerson('Ada')
        await buy(ada, org)
        return { org, ada }
      },
    ],
    'a cancelled seat': [
      0,
      async () => {
        const arranged = await adasSeat()
        await cancelOwnTicket(arranged.ada, arranged.org.code)
        return arranged
      },
    ],
    'an online Event': [
      0,
      () => adasSeat({ location: { kind: 'online', url: 'https://meet.example.com/summit' } }),
    ],
    'an ended Event': [
      0,
      async () => {
        const arranged = await adasSeat()
        await moveEvent(arranged.org.owner, arranged.org.id, past)
        return arranged
      },
    ],
    'a cancelled Event': [
      0,
      async () => {
        const arranged = await adasSeat()
        await cancelEvent(arranged.org.owner, arranged.org, await versionOf(arranged.org))
        return arranged
      },
    ],
  } as const

  it.each(Object.entries(seats))('gives the holder of %s this many codes', async (_, [
    expected,
    arrange,
  ]) => {
    const { org, ada } = await arrange()

    expect(await codesOf(ada, org.code)).toHaveLength(expected)
  })

  it.each([
    ['owner', null],
    ['admin', null],
    ['staff', null],
    ['non-Member', null],
    ['signed out', 'UNAUTHORIZED'],
  ] as const)("gives the %s no code of someone else's seat", async (caller, refusal) => {
    const { org } = await adasSeat()
    const context = await contextOf(caller, org)

    if (refusal) {
      await expect(codesOf(context, org.code)).rejects.toMatchObject({ code: refusal })
      return
    }
    expect(await codesOf(context, org.code)).toEqual([])
  })
})
