import { call } from '@orpc/server'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import {
  contextOf,
  onOwnConnection,
  ownedOrg,
  refusals,
  signedInMember,
  signedInPerson,
} from '#/testing/auth'
import {
  buy,
  cancelEvent,
  cancelOwnTicket,
  moveEvent,
  orderNamedTickets,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  type PublishedEventInput,
  past,
  placeOrder,
  register,
  running,
  versionOf,
  wholeEvent,
} from '#/testing/event'
import { guestEmail } from '#/testing/guests'
import { buyAndPay } from '#/testing/payments'
import { event } from './event.router'

type EventKey = { slug: string; code: string }
type Seat = { id: string; version: number }

/** The Event's seats as its attendee list shows them. */
async function seatsOf(context: ORPCContext, org: EventKey) {
  const { items } = await call(
    event.listRegistrations,
    { orgSlug: org.slug, code: org.code },
    { context },
  )
  return items
}

async function seatOf(context: ORPCContext, org: EventKey, name: string | null) {
  const found = (await seatsOf(context, org)).find((seat) => seat.name === name)
  if (!found) throw new Error(`No seat for ${name}`)
  return found
}

function checkIn(context: ORPCContext, org: EventKey, seat: Seat) {
  const input = {
    orgSlug: org.slug,
    code: org.code,
    registrationId: seat.id,
    version: seat.version,
  }
  return call(event.checkIn, input, { context })
}

function undo(context: ORPCContext, org: EventKey, seat: Seat) {
  const input = {
    orgSlug: org.slug,
    code: org.code,
    registrationId: seat.id,
    version: seat.version,
  }
  return call(event.undoCheckIn, input, { context })
}

/** The stored Registration, with what a Check-in must keep: its status and QR code. */
async function rowOf(context: ORPCContext, id: string) {
  const [row] = await context
    .getDb()
    .select({
      status: schema.registration.status,
      checkedInAt: schema.registration.checkedInAt,
      version: schema.registration.version,
      checkInToken: schema.registration.checkInToken,
    })
    .from(schema.registration)
    .where(eq(schema.registration.id, id))
  if (!row) throw new Error(`No Registration ${id}`)
  return row
}

/** A Published in-person Event that hasn't started, with Ada's active seat. */
async function withAda(input: PublishedEventInput = {}) {
  const org = await orgWithPublishedEvent(input)
  const ada = await signedInPerson('Ada')
  await register(ada, org.code)
  return { org, ada, seat: await seatOf(org.owner, org, 'Ada') }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('event.checkIn', () => {
  it.each(
    refusals(null),
  )('admits an active seat before the Event starts as %s, or refuses with %s', async (caller, refusal) => {
    const { org, seat } = await withAda()
    const before = await rowOf(org.owner, seat.id)
    const context = await contextOf(caller, org)

    if (refusal) {
      await expect(checkIn(context, org, seat)).rejects.toMatchObject({ code: refusal })
      expect(await rowOf(org.owner, seat.id)).toEqual(before)
      return
    }
    const admitted = await checkIn(context, org, seat)

    expect(admitted).toEqual({
      checkedInAt: expect.any(Date),
      version: seat.version + 1,
      alreadyCheckedIn: false,
    })
    expect(await rowOf(org.owner, seat.id)).toEqual({
      status: 'active',
      checkedInAt: admitted.checkedInAt,
      version: seat.version + 1,
      checkInToken: before.checkInToken,
    })
    expect(await seatOf(org.owner, org, 'Ada')).toMatchObject({
      checkedInAt: admitted.checkedInAt,
      version: seat.version + 1,
    })
  })

  const seats = {
    'an unnamed seat': async () => {
      const org = await orgWithPublishedEvent()
      const buyer = await signedInPerson('Buyer')
      const tickets = [{ ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 2 }]
      await placeOrder(buyer, { code: org.code, tickets })
      return { org, seat: await seatOf(org.owner, org, null) }
    },
    'a seat registered while the Event is running': async () => {
      const org = await orgWithPublishedEvent()
      await moveEvent(org.owner, org.id, running)
      await register(await signedInPerson('Late'), org.code)
      return { org, seat: await seatOf(org.owner, org, 'Late') }
    },
    'a seat bought while the Event is running': async () => {
      const org = await orgWithPaidTicketType()
      await moveEvent(org.owner, org.id, running)
      await buyAndPay(await signedInPerson('Late'), org)
      return { org, seat: await seatOf(org.owner, org, 'Late') }
    },
    'an unclaimed named seat': async () => {
      const org = await orgWithPublishedEvent({ namedTickets: true })
      await orderNamedTickets(org, [{ name: 'Lin', email: guestEmail('lin') }])
      const seat = await seatOf(org.owner, org, 'Lin')
      expect(seat).toMatchObject({ unclaimed: true })
      return { org, seat }
    },
    'a paid seat that was refunded in full': async () => {
      const org = await orgWithPaidTicketType()
      const buyer = await signedInPerson('Pat')
      const { refund } = await buyAndPay(buyer, org)
      await refund(12100, 'succeeded')
      const seat = await seatOf(org.owner, org, 'Pat')
      expect(seat).toMatchObject({ status: 'active', payment: { status: 'refunded' } })
      return { org, seat }
    },
  }

  it.each(Object.keys(seats) as (keyof typeof seats)[])('admits %s', async (kind) => {
    const { org, seat } = await seats[kind]()
    const staff = await signedInMember(org.orgId, 'staff')

    await checkIn(staff, org, seat)

    expect(await rowOf(org.owner, seat.id)).toMatchObject({
      status: 'active',
      checkedInAt: expect.any(Date),
    })
  })

  const refused = {
    'a pending seat': async () => {
      const org = await orgWithPaidTicketType()
      await buy(await signedInPerson('Pia'), org)
      return { org, seat: await seatOf(org.owner, org, 'Pia'), reason: 'REGISTRATION_NOT_ACTIVE' }
    },
    'a cancelled seat': async () => {
      const { org, ada, seat } = await withAda()
      await cancelOwnTicket(ada, org.code)
      return { org, seat, reason: 'REGISTRATION_NOT_ACTIVE' }
    },
    'a seat at an online Event': async () => {
      const online = { kind: 'online', url: 'https://meet.example.com/summit' } as const
      return { ...(await withAda({ location: online })), reason: 'CHECK_IN_CLOSED' }
    },
    'a seat at a Draft Event': async () => {
      const { org, ada, seat } = await withAda()
      await cancelOwnTicket(ada, org.code)
      await call(
        event.changeStatus,
        { orgSlug: org.slug, code: org.code, version: await versionOf(org), status: 'draft' },
        { context: org.owner },
      )
      return { org, seat, reason: 'CHECK_IN_CLOSED' }
    },
    'a seat at a cancelled Event': async () => {
      const { org, seat } = await withAda()
      await cancelEvent(org.owner, org, await versionOf(org))
      return { org, seat, reason: 'CHECK_IN_CLOSED' }
    },
    'a seat at an ended Event': async () => {
      const { org, seat } = await withAda()
      await moveEvent(org.owner, org.id, past)
      return { org, seat, reason: 'CHECK_IN_CLOSED' }
    },
  }

  it.each(
    Object.keys(refused) as (keyof typeof refused)[],
  )('refuses %s, changing nothing', async (kind) => {
    const { org, seat, reason } = await refused[kind]()
    const before = await rowOf(org.owner, seat.id)

    await expect(checkIn(org.owner, org, seat)).rejects.toMatchObject({
      code: reason,
      defined: true,
    })

    expect(await rowOf(org.owner, seat.id)).toEqual(before)
  })

  it('admits until the instant the Event ends, by the server clock', async () => {
    const { org, seat } = await withAda()
    vi.useFakeTimers({ toFake: ['Date'] })
    const now = new Date()
    await moveEvent(org.owner, org.id, { startsAt: past.startsAt, endsAt: now })

    await expect(checkIn(org.owner, org, seat)).rejects.toMatchObject({ code: 'CHECK_IN_CLOSED' })

    await moveEvent(org.owner, org.id, {
      startsAt: past.startsAt,
      endsAt: new Date(now.getTime() + 1),
    })
    expect(await checkIn(org.owner, org, seat)).toMatchObject({ checkedInAt: now })
  })

  it.each([
    ['checkIn', checkIn],
    ['undoCheckIn', undo],
  ] as const)("%s can't reach another Org's Event or another Event's seat", async (_, act) => {
    const { org, seat } = await withAda()
    await checkIn(org.owner, org, seat)
    const marked = await seatOf(org.owner, org, 'Ada')
    const other = await withAda()
    const stranger = await ownedOrg()
    const before = [await rowOf(org.owner, seat.id), await rowOf(org.owner, other.seat.id)]

    await expect(
      act(stranger.owner, { slug: stranger.slug, code: org.code }, marked),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(
      act(other.org.owner, { slug: other.org.slug, code: other.org.code }, marked),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(act(org.owner, org, other.seat)).rejects.toMatchObject({ code: 'NOT_FOUND' })

    expect([await rowOf(org.owner, seat.id), await rowOf(org.owner, other.seat.id)]).toEqual(before)
  })

  it('admits two simultaneous Check-ins once, telling the second when the first was', async () => {
    const { org, seat } = await withAda()
    const staff = await signedInMember(org.orgId, 'staff')

    const results = await Promise.all([
      checkIn(org.owner, org, seat),
      checkIn(onOwnConnection(staff), org, seat),
    ])

    const first = results.find((result) => !result.alreadyCheckedIn)
    const second = results.find((result) => result.alreadyCheckedIn)
    expect(first).toBeDefined()
    expect(second).toEqual({ ...first, alreadyCheckedIn: true })
    expect(await rowOf(org.owner, seat.id)).toMatchObject({
      checkedInAt: first?.checkedInAt,
      version: seat.version + 1,
    })
  })

  it('refuses a stale selection of a seat its Buyer has since named for someone else', async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    await orderNamedTickets(org, [{ name: 'Lin', email: guestEmail('lin') }])
    const stale = await seatOf(org.owner, org, 'Lin')
    const attendee = { name: 'Max', email: guestEmail('max') }
    await call(
      event.editTicket,
      { code: org.code, registrationId: stale.id, version: stale.version, attendee, answers: [] },
      { context: org.owner },
    )
    const before = await rowOf(org.owner, stale.id)

    await expect(checkIn(org.owner, org, stale)).rejects.toMatchObject({
      code: 'REGISTRATION_CONFLICT',
      defined: true,
    })

    expect(await rowOf(org.owner, stale.id)).toEqual(before)
  })
})

describe('event.undoCheckIn', () => {
  it.each(
    refusals(null),
  )('clears only the selected Check-in as %s, or refuses with %s', async (caller, refusal) => {
    const { org, seat } = await withAda()
    const bob = await signedInPerson('Bob')
    await register(bob, org.code)
    const bobs = await seatOf(org.owner, org, 'Bob')
    await checkIn(org.owner, org, seat)
    await checkIn(org.owner, org, bobs)
    const marked = await seatOf(org.owner, org, 'Ada')
    const before = await rowOf(org.owner, seat.id)
    const bobBefore = await rowOf(org.owner, bobs.id)
    const context = await contextOf(caller, org)

    if (refusal) {
      await expect(undo(context, org, marked)).rejects.toMatchObject({ code: refusal })
      expect(await rowOf(org.owner, seat.id)).toEqual(before)
      return
    }
    expect(await undo(context, org, marked)).toEqual({ version: marked.version + 1 })

    expect(await rowOf(org.owner, seat.id)).toEqual({
      ...before,
      checkedInAt: null,
      version: marked.version + 1,
    })
    expect(await rowOf(org.owner, bobs.id)).toEqual(bobBefore)
  })

  it('undoes a Check-in after the Event ends, and then refuses to admit the seat again', async () => {
    const { org, seat } = await withAda()
    await checkIn(org.owner, org, seat)
    await moveEvent(org.owner, org.id, past)
    const marked = await seatOf(org.owner, org, 'Ada')

    await undo(org.owner, org, marked)

    const cleared = await seatOf(org.owner, org, 'Ada')
    expect(cleared).toMatchObject({ checkedInAt: null })
    await expect(checkIn(org.owner, org, cleared)).rejects.toMatchObject({
      code: 'CHECK_IN_CLOSED',
    })
  })

  it('re-admits an undone seat, and a repeated or stale Undo leaves the new Check-in', async () => {
    const { org, seat } = await withAda()
    await checkIn(org.owner, org, seat)
    const first = await seatOf(org.owner, org, 'Ada')
    await undo(org.owner, org, first)
    const readmitted = await checkIn(org.owner, org, await seatOf(org.owner, org, 'Ada'))
    expect(readmitted).toMatchObject({ alreadyCheckedIn: false })

    // The first Undo sent again, from the list as it was before it.
    await expect(undo(org.owner, org, first)).rejects.toMatchObject({
      code: 'REGISTRATION_CONFLICT',
      defined: true,
    })

    expect(await rowOf(org.owner, seat.id)).toMatchObject({
      checkedInAt: readmitted.checkedInAt,
      version: readmitted.version,
    })
  })

  it('refuses an Undo once the seat is no longer checked in', async () => {
    const { org, seat } = await withAda()
    const before = await rowOf(org.owner, seat.id)

    await expect(undo(org.owner, org, seat)).rejects.toMatchObject({
      code: 'REGISTRATION_CONFLICT',
    })

    expect(await rowOf(org.owner, seat.id)).toEqual(before)
  })

  it('refuses to undo the Check-in a cancelled Event kept', async () => {
    const { org, seat } = await withAda()
    await checkIn(org.owner, org, seat)
    await cancelEvent(org.owner, org, await versionOf(org))
    const kept = await seatOf(org.owner, org, 'Ada')
    const before = await rowOf(org.owner, seat.id)

    await expect(undo(org.owner, org, kept)).rejects.toMatchObject({
      code: 'REGISTRATION_NOT_ACTIVE',
      defined: true,
    })

    expect(before.checkedInAt).not.toBeNull()
    expect(await rowOf(org.owner, seat.id)).toEqual(before)
  })
})
