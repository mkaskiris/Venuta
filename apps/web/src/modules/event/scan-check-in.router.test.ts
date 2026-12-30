import { inspect } from 'node:util'
import { call } from '@orpc/server'
import { claimTickets } from '@venuta/core'
import { openRequestDb, schema } from '@venuta/db'
import { inArray, sql } from 'drizzle-orm'
import { describe, expect, inject, it, vi } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import {
  contextOf,
  emailOf,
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
  publish,
  register,
  summit,
  versionOf,
  wholeEvent,
} from '#/testing/event'
import { guestEmail } from '#/testing/guests'
import { event } from './event.router'

type EventKey = { slug: string; code: string }

function scan(context: ORPCContext, org: EventKey, token: string) {
  return call(event.checkInByCode, { orgSlug: org.slug, code: org.code, token }, { context })
}

/** The stored Registrations of the Events, with what a scan may change and their codes. */
function seatsOf(context: ORPCContext, eventIds: string[]) {
  return context
    .getDb()
    .select({
      id: schema.registration.id,
      attendeeName: schema.registration.attendeeName,
      status: schema.registration.status,
      checkedInAt: schema.registration.checkedInAt,
      version: schema.registration.version,
      token: schema.registration.checkInToken,
    })
    .from(schema.registration)
    .where(inArray(schema.registration.eventId, eventIds))
    .orderBy(schema.registration.id)
}

/** The Event's stored Registration by Attendee name, or its first unnamed one. */
async function seatOf(context: ORPCContext, eventId: string, name: string | null) {
  const found = (await seatsOf(context, [eventId])).find((row) => row.attendeeName === name)
  if (!found) throw new Error(`No seat for ${name}`)
  return found
}

/** A Published in-person Event that hasn't started, with Ada's active seat. */
async function withAda(input: PublishedEventInput = {}) {
  const org = await orgWithPublishedEvent(input)
  const ada = await signedInPerson('Ada')
  await register(ada, org.code)
  return { org, ada, seat: await seatOf(org.owner, org.id, 'Ada') }
}

describe('event.checkInByCode', () => {
  it.each(
    refusals(null),
  )('admits the seat a code names, and names it, as %s, or refuses with %s', async (caller, refusal) => {
    const { org, seat } = await withAda()
    const context = await contextOf(caller, org)

    if (refusal) {
      await expect(scan(context, org, seat.token)).rejects.toMatchObject({ code: refusal })
      expect(await seatOf(org.owner, org.id, 'Ada')).toEqual(seat)
      return
    }
    const admitted = await scan(context, org, seat.token)

    expect(admitted).toEqual({
      registrationId: seat.id,
      name: 'Ada',
      ticketType: 'General admission',
      admits: wholeEvent,
      checkedInAt: expect.any(Date),
      version: seat.version + 1,
      alreadyCheckedIn: false,
    })
    expect(await seatOf(org.owner, org.id, 'Ada')).toEqual({
      ...seat,
      checkedInAt: admitted.checkedInAt,
      version: seat.version + 1,
    })
  })

  it('names the Buyer of an unnamed seat', async () => {
    const org = await orgWithPublishedEvent()
    const buyer = await signedInPerson('Bea')
    const tickets = [{ ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 2 }]
    await placeOrder(buyer, { code: org.code, tickets })
    const seat = await seatOf(org.owner, org.id, null)

    expect(await scan(org.owner, org, seat.token)).toMatchObject({
      registrationId: seat.id,
      name: null,
      buyer: { name: 'Bea', email: await emailOf(buyer) },
      ticketType: 'General admission',
    })
  })

  it('answers a repeated scan with the first Check-in time, changing nothing', async () => {
    const { org, seat } = await withAda()
    const first = await scan(org.owner, org, seat.token)
    const marked = await seatOf(org.owner, org.id, 'Ada')

    expect(await scan(org.owner, org, seat.token)).toEqual({ ...first, alreadyCheckedIn: true })
    expect(await seatOf(org.owner, org.id, 'Ada')).toEqual(marked)
  })

  it('keeps the token out of the error log when the lookup fails', async () => {
    const { org, seat } = await withAda()
    const { db, close } = openRequestDb(inject('databaseUrl'))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      // Shadow only this connection's table so the lookup fails inside Postgres.
      await db.execute(sql`create temporary table registration (id text)`)
      await expect(scan({ ...org.owner, getDb: () => db }, org, seat.token)).rejects.toThrow()
      expect(log).toHaveBeenCalled()
      expect(inspect(log.mock.calls)).not.toContain(seat.token)
    } finally {
      log.mockRestore()
      await close()
    }
  })

  const unknown = {
    'a long QR payload': async () => {
      const { org } = await withAda()
      return { org, token: 'x'.repeat(512), events: [org.id] }
    },
    'text that is no code': async () => {
      const { org } = await withAda()
      return { org, token: 'https://evil.example/', events: [org.id] }
    },
    "another Org's code": async () => {
      const theirs = await withAda()
      const { org } = await withAda()
      return { org, token: theirs.seat.token, events: [org.id, theirs.org.id] }
    },
    "a code for another of the Org's Events": async () => {
      const { org } = await withAda()
      const created = await call(
        event.create,
        { orgSlug: org.slug, event: summit },
        { context: org.owner },
      )
      const other = await publish(org.owner, org.slug, created)
      const ada = await signedInPerson('Ada')
      await register(ada, other.shortCode)
      const theirs = await seatOf(org.owner, other.id, 'Ada')
      return { org, token: theirs.token, events: [org.id, other.id] }
    },
    'a code replaced when its Buyer named someone else': async () => {
      const org = await orgWithPublishedEvent({ namedTickets: true })
      await orderNamedTickets(org, [{ name: 'Lin', email: guestEmail('lin') }])
      const stale = await seatOf(org.owner, org.id, 'Lin')
      const attendee = { name: 'Max', email: guestEmail('max') }
      await call(
        event.editTicket,
        { code: org.code, registrationId: stale.id, version: stale.version, attendee, answers: [] },
        { context: org.owner },
      )
      return { org, token: stale.token, events: [org.id] }
    },
    'a code replaced when its Attendee claimed it': async () => {
      const org = await orgWithPublishedEvent({ namedTickets: true })
      const lin = await signedInPerson('Lin')
      const email = await emailOf(lin)
      await orderNamedTickets(org, [{ name: 'Lin', email }])
      const stale = await seatOf(org.owner, org.id, 'Lin')
      await claimTickets(org.owner.getDb(), await idOf(lin), email)
      expect((await seatOf(org.owner, org.id, 'Lin')).token).not.toBe(stale.token)
      return { org, token: stale.token, events: [org.id] }
    },
  }

  it.each(
    Object.keys(unknown) as (keyof typeof unknown)[],
  )('refuses %s alike, admitting nobody', async (kind) => {
    const { org, token, events } = await unknown[kind]()
    const before = await seatsOf(org.owner, events)

    await expect(scan(org.owner, org, token)).rejects.toMatchObject({
      code: 'TICKET_CODE_UNKNOWN',
      defined: true,
      data: undefined,
    })

    expect(await seatsOf(org.owner, events)).toEqual(before)
  })

  const refused = {
    'a pending seat': async () => {
      const org = await orgWithPaidTicketType()
      await buy(await signedInPerson('Pia'), org)
      return { org, name: 'Pia', reason: 'REGISTRATION_NOT_ACTIVE' }
    },
    'a cancelled seat': async () => {
      const { org, ada } = await withAda()
      await cancelOwnTicket(ada, org.code)
      return { org, name: 'Ada', reason: 'REGISTRATION_NOT_ACTIVE' }
    },
    'a seat at an online Event': async () => {
      const online = { kind: 'online', url: 'https://meet.example.com/summit' } as const
      return { ...(await withAda({ location: online })), name: 'Ada', reason: 'CHECK_IN_CLOSED' }
    },
    'a seat at a cancelled Event': async () => {
      const { org } = await withAda()
      await cancelEvent(org.owner, org, await versionOf(org))
      return { org, name: 'Ada', reason: 'CHECK_IN_CLOSED' }
    },
    'a seat at an ended Event': async () => {
      const { org } = await withAda()
      await moveEvent(org.owner, org.id, past)
      return { org, name: 'Ada', reason: 'CHECK_IN_CLOSED' }
    },
  }

  it.each(
    Object.keys(refused) as (keyof typeof refused)[],
  )('refuses %s as by hand, without naming it', async (kind) => {
    const { org, name, reason } = await refused[kind]()
    const before = await seatOf(org.owner, org.id, name)

    await expect(scan(org.owner, org, before.token)).rejects.toMatchObject({
      code: reason,
      defined: true,
      data: undefined,
    })

    expect(await seatOf(org.owner, org.id, name)).toEqual(before)
  })

  it("can't reach another Org's Event", async () => {
    const { org, seat } = await withAda()
    const stranger = await ownedOrg()

    await expect(
      scan(stranger.owner, { slug: stranger.slug, code: org.code }, seat.token),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })

    expect(await seatOf(org.owner, org.id, 'Ada')).toEqual(seat)
  })

  it('admits a seat scanned and checked in by hand at once only once, telling the second the first time', async () => {
    const { org, seat } = await withAda()
    const staff = await signedInMember(org.orgId, 'staff')

    const [scanned, manual] = await Promise.all([
      scan(onOwnConnection(staff), org, seat.token),
      call(
        event.checkIn,
        { orgSlug: org.slug, code: org.code, registrationId: seat.id, version: seat.version },
        { context: org.owner },
      ),
    ])

    expect([scanned.alreadyCheckedIn, manual.alreadyCheckedIn].sort()).toEqual([false, true])
    expect(scanned.checkedInAt).toEqual(manual.checkedInAt)
    expect(await seatOf(org.owner, org.id, 'Ada')).toMatchObject({
      checkedInAt: manual.checkedInAt,
      version: seat.version + 1,
    })
  })

  it('never admits a code its Buyer replaces at the same moment', async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    await orderNamedTickets(org, [{ name: 'Lin', email: guestEmail('lin') }])
    const seat = await seatOf(org.owner, org.id, 'Lin')
    const attendee = { name: 'Max', email: guestEmail('max') }

    const [scanned, edited] = await Promise.allSettled([
      scan(onOwnConnection(org.owner), org, seat.token),
      call(
        event.editTicket,
        { code: org.code, registrationId: seat.id, version: seat.version, attendee, answers: [] },
        { context: org.owner },
      ),
    ])

    // Whichever takes the Event lock first wins; the other is refused.
    if (scanned.status === 'fulfilled') {
      expect(edited).toMatchObject({ status: 'rejected', reason: { code: 'TICKET_CHECKED_IN' } })
      expect(await seatOf(org.owner, org.id, 'Lin')).toMatchObject({ token: seat.token })
    } else {
      expect(scanned.reason).toMatchObject({ code: 'TICKET_CODE_UNKNOWN' })
      expect(await seatOf(org.owner, org.id, 'Max')).toMatchObject({ checkedInAt: null })
    }
  })

  it('never admits a code its Attendee claims at the same moment', async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const lin = await signedInPerson('Lin')
    const email = await emailOf(lin)
    await orderNamedTickets(org, [{ name: 'Lin', email }])
    const seat = await seatOf(org.owner, org.id, 'Lin')

    const personId = await idOf(lin)
    const [scanned, claimed] = await Promise.allSettled([
      scan(onOwnConnection(org.owner), org, seat.token),
      claimTickets(org.owner.getDb(), personId, email),
    ])

    expect(claimed.status).toBe('fulfilled')
    const after = await seatOf(org.owner, org.id, 'Lin')
    // A checked-in ticket keeps the holder and code it was admitted with.
    if (scanned.status === 'fulfilled') {
      expect(after).toMatchObject({ token: seat.token, checkedInAt: scanned.value.checkedInAt })
    } else {
      expect(scanned.reason).toMatchObject({ code: 'TICKET_CODE_UNKNOWN' })
      expect(after).toMatchObject({ checkedInAt: null })
      expect(after.token).not.toBe(seat.token)
    }
  })
})

/** The signed-in Person's id. */
async function idOf(context: ORPCContext) {
  const session = await context.getAuth().api.getSession({ headers: context.headers })
  if (!session) throw new Error('Not signed in')
  return session.user.id
}
