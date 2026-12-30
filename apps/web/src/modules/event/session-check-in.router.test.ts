import { call } from '@orpc/server'
import type { Session } from '@venuta/core'
import { claimTickets } from '@venuta/core'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { contextOf, emailOf, onOwnConnection, refusals, signedInPerson } from '#/testing/auth'
import {
  addSession,
  buy,
  cancelEvent,
  cancelTicket,
  markCheckedIn,
  moveEvent,
  onDays,
  orderNamedTickets,
  orgWithDayTicket,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  type PublishedOrg,
  past,
  placeOrder,
  register,
  running,
  showAgenda,
  summit,
  versionOf,
  wholeEvent,
} from '#/testing/event'
import { event } from './event.router'

type Org = Pick<PublishedOrg, 'slug' | 'code' | 'owner' | 'id'>
type Door = Pick<Session, 'id'>

/** The Event's stored tickets, with what a Check-in may change, and their places. */
async function stored(org: Org) {
  const db = org.owner.getDb()
  const tickets = await db
    .select({
      id: schema.registration.id,
      status: schema.registration.status,
      name: schema.registration.attendeeName,
      personId: schema.registration.personId,
      checkedInAt: schema.registration.checkedInAt,
      version: schema.registration.version,
      token: schema.registration.checkInToken,
    })
    .from(schema.registration)
    .where(eq(schema.registration.eventId, org.id))
    .orderBy(schema.registration.id)
  const places = await db
    .select({
      registrationId: schema.sessionPlace.registrationId,
      sessionId: schema.sessionPlace.sessionId,
      checkedInAt: schema.sessionPlace.checkedInAt,
    })
    .from(schema.sessionPlace)
    .where(eq(schema.sessionPlace.eventId, org.id))
    .orderBy(schema.sessionPlace.registrationId, schema.sessionPlace.sessionId)
  return { tickets, places }
}

async function onlyTicket(org: Org) {
  const [ticket] = (await stored(org)).tickets
  if (!ticket) throw new Error('No ticket')
  return ticket
}

const inputOf = (org: Org) => ({ orgSlug: org.slug, code: org.code })

async function scan(context: ORPCContext, org: Org, door: Door) {
  const { token } = await onlyTicket(org)
  return call(event.checkInByCode, { ...inputOf(org), token, sessionId: door.id }, { context })
}

/** Checks the ticket in by hand, from its current version unless `version` says so. */
async function checkIn(context: ORPCContext, org: Org, door: Door, version?: number) {
  const { id, version: current } = await onlyTicket(org)
  const input = { ...inputOf(org), registrationId: id, version: version ?? current }
  return call(event.checkIn, { ...input, sessionId: door.id }, { context })
}

async function undo(context: ORPCContext, org: Org, door: Door, version?: number) {
  const { id, version: current } = await onlyTicket(org)
  const input = { ...inputOf(org), registrationId: id, version: version ?? current }
  return call(event.undoCheckIn, { ...input, sessionId: door.id }, { context })
}

async function sessionsOf(org: Org) {
  return call(event.sessions, inputOf(org), { context: org.owner })
}

/** Ada's ticket with a place in a workshop that takes `places`. */
async function withPlace(places: number | null = null) {
  const org = await orgWithPublishedEvent()
  const workshop = await addSession(org, 'Workshop', { places })
  const ada = await signedInPerson('Ada')
  await register(ada, org.code)
  return { org, workshop, ada }
}

/** Ada's ticket, sold before the workshop was added, so without a place in it. */
async function withoutPlace(places: number | null) {
  const org = await orgWithPublishedEvent()
  const ada = await signedInPerson('Ada')
  await register(ada, org.code)
  return { org, ada, workshop: await addSession(org, 'Workshop', { places }) }
}

/** Opens the Session to everyone. */
function open(org: Org, { id, version, performers: _, ...session }: Session) {
  const input = { ...session, entry: 'open' as const, places: null }
  return call(
    event.updateSession,
    { ...inputOf(org), sessionId: id, version, session: input },
    { context: org.owner },
  )
}

describe('a Check-in at a Session', () => {
  it.each(
    refusals(null),
  )('is made by code and by hand, and undone, by %s, or refused with %s', async (caller, refusal) => {
    const { org, workshop } = await withPlace(12)
    const context = await contextOf(caller, org)
    const before = await stored(org)

    if (refusal) {
      for (const attempt of [scan, checkIn, undo])
        await expect(attempt(context, org, workshop)).rejects.toMatchObject({ code: refusal })
      expect(await stored(org)).toEqual(before)
      return
    }
    const scanned = await scan(context, org, workshop)
    expect(scanned).toMatchObject({
      name: 'Ada',
      ticketType: 'General admission',
      alreadyCheckedIn: false,
    })
    // Not at the entrance.
    expect(await stored(org)).toEqual({
      tickets: [{ ...before.tickets[0], version: scanned.version }],
      places: [{ ...before.places[0], checkedInAt: scanned.checkedInAt }],
    })
    expect(await sessionsOf(org)).toMatchObject([{ chosenCount: 1, checkedInCount: 1 }])

    const { version } = await undo(context, org, workshop)
    expect(await stored(org)).toEqual({ ...before, tickets: [{ ...before.tickets[0], version }] })
    expect(await checkIn(context, org, workshop)).toMatchObject({ alreadyCheckedIn: false })
  })

  it("can't be reached by a Member of another Org, nor for its Session at another's Event", async () => {
    const { org, workshop } = await withPlace()
    const other = await withPlace()
    const before = await stored(org)
    const theirs = { ...org, slug: other.org.slug }

    for (const attempt of [scan, checkIn, undo])
      await expect(attempt(other.org.owner, theirs, workshop)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      })
    for (const attempt of [scan, checkIn])
      await expect(attempt(org.owner, org, other.workshop)).rejects.toMatchObject({
        code: 'SESSION_WITHOUT_CHECK_IN',
      })

    expect(await stored(org)).toEqual(before)
  })

  it('answers a second one with the time of the first, changing nothing', async () => {
    const { org, workshop } = await withPlace()
    const first = await scan(org.owner, org, workshop)
    const marked = await stored(org)

    expect(await scan(org.owner, org, workshop)).toEqual({ ...first, alreadyCheckedIn: true })
    expect(await checkIn(org.owner, org, workshop, 0)).toMatchObject({
      checkedInAt: first.checkedInAt,
      alreadyCheckedIn: true,
    })
    expect(await stored(org)).toEqual(marked)
  })

  it('marks one scanned at two doors at once only once', async () => {
    const { org, workshop } = await withoutPlace(null)

    const [one, other] = await Promise.all([
      scan(onOwnConnection(org.owner), org, workshop),
      scan(org.owner, org, workshop),
    ])

    expect([one.alreadyCheckedIn, other.alreadyCheckedIn].sort()).toEqual([false, true])
    expect(one.checkedInAt).toEqual(other.checkedInAt)
  })

  it('leaves the entrance, where the same ticket is checked in too', async () => {
    const { org, workshop } = await withPlace()
    await scan(org.owner, org, workshop)
    const { token } = await onlyTicket(org)

    const entrance = await call(
      event.checkInByCode,
      { ...inputOf(org), token },
      { context: org.owner },
    )

    expect(entrance.alreadyCheckedIn).toBe(false)
    await undo(org.owner, org, workshop)
    expect(await stored(org)).toMatchObject({
      tickets: [{ checkedInAt: entrance.checkedInAt }],
      places: [{ checkedInAt: null }],
    })
    expect(await call(event.attendance, inputOf(org), { context: org.owner })).toEqual({
      checkedIn: 1,
      active: 1,
    })
  })

  it('refuses a ticket without a place where there is a limit, also with room', async () => {
    const { org, workshop } = await withoutPlace(12)
    const before = await stored(org)

    for (const attempt of [scan, checkIn])
      await expect(attempt(org.owner, org, workshop)).rejects.toMatchObject({
        code: 'NO_PLACE_IN_SESSION',
        message: 'No place in this session',
      })

    expect(await stored(org)).toEqual(before)
  })

  it('gives a walk-in the place where there is no limit, also at the same time and once started, and Undo keeps it', async () => {
    const { org, ada, workshop } = await withoutPlace(null)
    const talk = await addSession(org, 'Talk')
    await showAgenda(org)
    const { id, version } = await onlyTicket(org)
    await call(
      event.changeSessions,
      { code: org.code, registrationId: id, version, sessionIds: [talk.id] },
      { context: ada },
    )
    await moveEvent(org.owner, org.id, running)

    const { checkedInAt } = await scan(org.owner, org, workshop)

    const place = (door: Door, at: Date | null) =>
      expect.objectContaining({ sessionId: door.id, checkedInAt: at })
    const kept = (await stored(org)).places
    expect(kept).toHaveLength(2)
    expect(kept).toEqual(expect.arrayContaining([place(talk, null), place(workshop, checkedInAt)]))
    await undo(org.owner, org, workshop)
    const after = (await stored(org)).places
    expect(after).toHaveLength(2)
    expect(after).toEqual(expect.arrayContaining([place(talk, null), place(workshop, null)]))
  })

  it.each([
    null,
    12,
  ])('refuses a day ticket for another day, with a limit of %s', async (places) => {
    const org = await orgWithDayTicket(['2099-05-21'])
    const ada = await signedInPerson('Ada')
    await register(ada, org.code, org.dayTicket.id, { admits: onDays('2099-05-21') })
    const friday = await addSession(org, 'Friday', { day: 1, places })
    const saturday = await addSession(org, 'Saturday', { day: 2 })
    const before = await stored(org)

    await expect(scan(org.owner, org, friday)).rejects.toMatchObject({
      code: 'TICKET_NOT_FOR_SESSION',
    })

    expect(await stored(org)).toEqual(before)
    // Its own day, though that is not today.
    expect(await scan(org.owner, org, saturday)).toMatchObject({ alreadyCheckedIn: false })
  })

  it.each([
    null,
    12,
  ])('admits a ticket for a number of Sessions only to those it picked, with a limit of %s', async (places) => {
    const { org, workshop } = await withPlace(places)
    // No form sells one yet.
    await org.owner
      .getDb()
      .update(schema.ticketType)
      .set({ admits: 'sessions', sessionCount: 1 })
      .where(eq(schema.ticketType.id, org.ticketTypeId))
    const other = await addSession(org, 'Other', { places })
    const before = await stored(org)

    await expect(scan(org.owner, org, other)).rejects.toMatchObject({
      code: 'TICKET_NOT_FOR_SESSION',
    })

    expect(await stored(org)).toEqual(before)
    expect(await scan(org.owner, org, workshop)).toMatchObject({ alreadyCheckedIn: false })
  })

  const closed = {
    'an online Event': async () => {
      const place = await withPlace()
      const { org } = place
      await call(
        event.update,
        { ...inputOf(org), version: await versionOf(org), event: online },
        {
          context: org.owner,
        },
      )
      return { ...place, reason: 'CHECK_IN_CLOSED' }
    },
    'a cancelled Event': async () => {
      const place = await withPlace()
      await cancelEvent(place.org.owner, place.org, await versionOf(place.org))
      return { ...place, reason: 'CHECK_IN_CLOSED' }
    },
    'an ended Event': async () => {
      const place = await withPlace()
      await moveEvent(place.org.owner, place.org.id, past)
      return { ...place, reason: 'CHECK_IN_CLOSED' }
    },
    'a Session open to everyone': async () => {
      const place = await withPlace()
      await open(place.org, place.workshop)
      return { ...place, reason: 'SESSION_WITHOUT_CHECK_IN' }
    },
    'a pending ticket': async () => {
      const org = await orgWithPaidTicketType()
      const workshop = await addSession(org, 'Workshop')
      await buy(await signedInPerson('Pia'), org)
      return { org, workshop, reason: 'REGISTRATION_NOT_ACTIVE' }
    },
    'a cancelled ticket': async () => {
      const place = await withPlace()
      await cancelTicket(place.ada, place.org.code, (await onlyTicket(place.org)).id)
      return { ...place, reason: 'REGISTRATION_NOT_ACTIVE' }
    },
  }

  it.each(Object.keys(closed) as (keyof typeof closed)[])('is refused at %s', async (kind) => {
    const { org, workshop, reason } = await closed[kind]()
    const before = await stored(org)

    for (const attempt of [scan, checkIn])
      await expect(attempt(org.owner, org, workshop)).rejects.toMatchObject({ code: reason })

    expect(await stored(org)).toEqual(before)
  })

  it('is neither made nor undone from an outdated copy of the ticket', async () => {
    const { org, workshop } = await withPlace()
    const { version } = await onlyTicket(org)
    const stale = { code: 'REGISTRATION_CONFLICT' }
    await expect(checkIn(org.owner, org, workshop, version + 1)).rejects.toMatchObject(stale)
    // Nothing to undo.
    await expect(undo(org.owner, org, workshop)).rejects.toMatchObject(stale)

    const first = await scan(org.owner, org, workshop)
    await undo(org.owner, org, workshop, first.version)
    const second = await scan(org.owner, org, workshop)

    await expect(undo(org.owner, org, workshop, first.version)).rejects.toMatchObject(stale)
    expect((await stored(org)).places).toMatchObject([{ checkedInAt: second.checkedInAt }])
  })

  it('can be undone once the Event ended and the Session is open to everyone', async () => {
    const { org, workshop } = await withPlace()
    await scan(org.owner, org, workshop)
    await open(org, workshop)
    await moveEvent(org.owner, org.id, past)

    await undo(org.owner, org, workshop)

    expect((await stored(org)).places).toMatchObject([{ checkedInAt: null }])
  })
})

const online = {
  ...summit,
  location: { kind: 'online' as const, url: 'https://meet.example.com/summit' },
}

describe('a ticket checked in at a Session', () => {
  it("can't be edited, corrected or cancelled, or give up that Session, until it is undone", async () => {
    const { org, workshop, ada } = await withPlace()
    const talk = await addSession(org, 'Talk')
    await showAgenda(org)
    await scan(org.owner, org, workshop)
    const { id: registrationId } = await onlyTicket(org)
    const before = await stored(org)
    const version = async () => (await onlyTicket(org)).version
    const own = { code: org.code, registrationId }
    const managed = { ...inputOf(org), registrationId }
    const locked = [
      async () =>
        call(event.editTicket, { ...own, version: await version(), answers: [] }, { context: ada }),
      async () =>
        call(
          event.correctTicket,
          { ...managed, version: await version(), name: 'Ada L.', answers: [] },
          { context: org.owner },
        ),
      async () => call(event.cancelRegistration, own, { context: ada }),
      async () => call(event.cancelAttendeeRegistration, managed, { context: org.owner }),
    ]
    const choose = async (sessionIds: string[]) =>
      call(event.changeSessions, { ...own, version: await version(), sessionIds }, { context: ada })

    for (const attempt of locked)
      await expect(attempt()).rejects.toMatchObject({ code: 'TICKET_CHECKED_IN' })
    await expect(choose([talk.id])).rejects.toMatchObject({
      code: 'SESSION_CHECKED_IN',
      message: 'This ticket was checked in at Workshop, so it keeps it.',
    })
    await expect(
      call(
        event.changeAttendeeSessions,
        { ...managed, version: await version(), sessionIds: [] },
        { context: org.owner },
      ),
    ).rejects.toMatchObject({ code: 'SESSION_CHECKED_IN' })
    expect(await stored(org)).toEqual(before)
    const { tickets } = await call(event.getTickets, { code: org.code }, { context: ada })
    expect(tickets).toMatchObject([{ checkedIn: true, edit: null, changesSessions: true }])
    await choose([workshop.id, talk.id])

    await undo(org.owner, org, workshop)
    await choose([talk.id])
    for (const attempt of locked.slice(0, 3)) await attempt()
  })

  it("isn't claimed by signing in until it is undone", async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const workshop = await addSession(org, 'Workshop')
    const lin = await signedInPerson('Lin')
    const email = await emailOf(lin)
    await orderNamedTickets(org, [{ name: 'Lin', email }])
    await scan(org.owner, org, workshop)
    const before = await stored(org)
    const session = await lin.getAuth().api.getSession({ headers: lin.headers })
    if (!session) throw new Error('Not signed in')
    const signIn = () => claimTickets(lin.getDb(), session.user.id, email)

    expect(await signIn()).toEqual([])
    expect(await stored(org)).toEqual(before)

    await undo(org.owner, org, workshop)
    expect(await signIn()).toHaveLength(1)
    expect(await onlyTicket(org)).toMatchObject({ personId: session.user.id })
  })

  it('keeps its Event in person until it is undone, and its Check-in when the Event is cancelled', async () => {
    const { org, workshop } = await withPlace()
    const { checkedInAt } = await scan(org.owner, org, workshop)

    await expect(
      call(
        event.update,
        { ...inputOf(org), version: await versionOf(org), event: online },
        { context: org.owner },
      ),
    ).rejects.toMatchObject({ code: 'EVENT_HAS_CHECK_INS' })
    expect(await call(event.get, inputOf(org), { context: org.owner })).toMatchObject({
      checkedInCount: 1,
    })

    await cancelEvent(org.owner, org, await versionOf(org))
    expect(await stored(org)).toMatchObject({
      tickets: [{ status: 'cancelled' }],
      places: [{ checkedInAt }],
    })
  })

  it('loses the Check-in with a deleted Session', async () => {
    const { org, workshop, ada } = await withPlace()
    await scan(org.owner, org, workshop)

    await call(
      event.deleteSession,
      { ...inputOf(org), sessionId: workshop.id, version: workshop.version },
      { context: org.owner },
    )

    await cancelTicket(ada, org.code, (await onlyTicket(org)).id)
  })
})

describe('the list of who chose a Session', () => {
  function list(
    context: ORPCContext,
    org: Org,
    door: Door,
    filter: { attendance?: 'checked_in' | 'not_checked_in'; search?: string } = {},
  ) {
    return call(
      event.listRegistrations,
      { ...inputOf(org), sessionId: door.id, ...filter },
      { context },
    )
  }

  it('has each pending and active ticket with a place, its holder and its Check-in there', async () => {
    const org = await orgWithPaidTicketType()
    const talk = await addSession(org, 'Talk', { startsAt: '08:00', endsAt: '09:00' })
    const early = await signedInPerson('Early')
    await register(early, org.code)
    const workshop = await addSession(org, 'Workshop')
    const bea = await signedInPerson('Bea')
    await placeOrder(bea, {
      code: org.code,
      tickets: [{ ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 2 }],
    })
    await buy(await signedInPerson('Pia'), org)
    const gone = await signedInPerson('Gone')
    await register(gone, org.code)
    const { tickets } = await stored(org)
    const idOf = (name: string | null) => tickets.find((each) => each.name === name)?.id ?? ''
    await cancelTicket(gone, org.code, idOf('Gone'))
    // At the entrance, which says nothing about the Session.
    await markCheckedIn(org.owner, idOf(null))
    const { checkedInAt } = await call(
      event.checkIn,
      { ...inputOf(org), registrationId: idOf('Bea'), version: 0, sessionId: workshop.id },
      { context: org.owner },
    )

    const { items } = await list(org.owner, org, workshop)

    expect(items).toHaveLength(3)
    expect(items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Bea',
          ticketType: 'General admission',
          checkedInAtSession: checkedInAt,
          sessionCheckIns: ['Workshop'],
        }),
        expect.objectContaining({
          name: null,
          buyer: expect.objectContaining({ name: 'Bea' }),
          checkedInAtSession: null,
          sessionCheckIns: [],
        }),
        expect.objectContaining({ name: 'Pia', ticketType: 'VIP', status: 'pending' }),
      ]),
    )
    expect(await sessionsOf(org)).toMatchObject([
      { title: 'Talk', chosenCount: 4, checkedInCount: 0 },
      { title: 'Workshop', chosenCount: 3, checkedInCount: 1 },
    ])
    const names = async (door: Door, filter: Parameters<typeof list>[3]) =>
      (await list(org.owner, org, door, filter)).items.map(({ name }) => name)
    expect(await names(workshop, { attendance: 'checked_in' })).toEqual(['Bea'])
    expect(await names(workshop, { attendance: 'not_checked_in' })).toEqual([null])
    expect(await names(talk, { search: 'early' })).toEqual(['Early'])
    expect(await names(workshop, { search: 'early' })).toEqual([])
  })

  it.each(refusals(null))('is read by %s, or refused with %s', async (caller, refusal) => {
    const { org, workshop } = await withPlace()
    const read = list(await contextOf(caller, org), org, workshop)

    if (refusal) await expect(read).rejects.toMatchObject({ code: refusal })
    else expect((await read).items).toMatchObject([{ name: 'Ada' }])
  })

  it("shows nobody of another Org's Session", async () => {
    const { org } = await withPlace()
    const other = await withPlace()

    expect((await list(org.owner, org, other.workshop)).items).toEqual([])
  })
})
