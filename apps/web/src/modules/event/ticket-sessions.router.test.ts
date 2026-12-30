import { call } from '@orpc/server'
import type { Session } from '@venuta/core'
import { describe, expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { contextOf, onOwnConnection, refusals, signedInPerson } from '#/testing/auth'
import {
  addSession,
  buy,
  cancelEvent,
  cancelOwnTicket,
  closeDetails,
  markCheckedIn,
  moveEvent,
  moveToDay,
  orderForOthers,
  orgWithDayTicket,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  type PublishedOrg,
  past,
  register,
  showAgenda,
  versionOf,
} from '#/testing/event'
import { event } from './event.router'

const noon = { startsAt: '12:00', endsAt: '13:00' }

/** The context's Person's tickets for the Event, as My tickets gets them. */
async function ticketsOf(context: ORPCContext, org: PublishedOrg) {
  return (await call(event.getTickets, { code: org.code }, { context })).tickets
}

async function ownTicket(context: ORPCContext, org: PublishedOrg) {
  const ticket = (await ticketsOf(context, org)).find(({ own }) => own)
  if (!ticket) throw new Error('No ticket of their own')
  return ticket
}

const titlesOf = (ticket: { sessions: { title: string }[] }) =>
  ticket.sessions.map(({ title }) => title)

function choicesOf(context: ORPCContext, org: PublishedOrg, registrationId: string) {
  return call(event.sessionChoices, { code: org.code, registrationId }, { context })
}

function readAsMember(context: ORPCContext, org: PublishedOrg, registrationId: string) {
  return call(
    event.attendeeSessions,
    { orgSlug: org.slug, code: org.code, registrationId },
    { context },
  )
}

/** Gives the ticket places in exactly `sessions`, from its current version unless `version` says so. */
async function change(
  context: ORPCContext,
  org: PublishedOrg,
  registrationId: string,
  sessions: Pick<Session, 'id'>[],
  version?: number,
) {
  const from = version ?? (await readAsMember(org.owner, org, registrationId)).version
  const sessionIds = sessions.map(({ id }) => id)
  return call(
    event.changeSessions,
    { code: org.code, registrationId, version: from, sessionIds },
    { context },
  )
}

function changeAsMember(
  context: ORPCContext,
  org: PublishedOrg,
  registrationId: string,
  sessions: Pick<Session, 'id'>[],
  version = 0,
) {
  const sessionIds = sessions.map(({ id }) => id)
  return call(
    event.changeAttendeeSessions,
    { orgSlug: org.slug, code: org.code, registrationId, version, sessionIds },
    { context },
  )
}

async function countsOf(org: PublishedOrg) {
  const input = { orgSlug: org.slug, code: org.code }
  const sessions = await call(event.sessions, input, { context: org.owner })
  return Object.fromEntries(sessions.map(({ title, chosenCount }) => [title, chosenCount]))
}

/** Opens the Session to everyone. */
function open(org: PublishedOrg, { id, version, performers: _, ...session }: Session) {
  return call(
    event.updateSession,
    {
      orgSlug: org.slug,
      code: org.code,
      sessionId: id,
      version,
      session: { ...session, entry: 'open', places: null },
    },
    { context: org.owner },
  )
}

/** Ada's ticket for an Event with two workshops at the same time, one taking `places`. */
async function betweenTwo(places: number | null = null) {
  const org = await orgWithPublishedEvent()
  const pricing = await addSession(org, 'Pricing', { places })
  const interviews = await addSession(org, 'Interviews', { places })
  await showAgenda(org)
  const ada = await signedInPerson('Ada')
  await register(ada, org.code)
  const { id } = await ownTicket(ada, org)
  return { org, pricing, interviews, ada, id }
}

describe('the Sessions a holder can choose', () => {
  it('are those their ticket covers, in agenda order, each with its state', async () => {
    const dates = ['2099-05-20', '2099-05-22']
    const org = await orgWithDayTicket(dates)
    await addSession(org, 'Closing', { day: 3 })
    await addSession(org, 'Lunch', { ...noon, entry: 'open' })
    const full = await addSession(org, 'Full', { places: 1 })
    await addSession(org, 'Few', { places: 5 })
    await addSession(org, 'Many', { places: 6, room: 'Hall B' })
    await addSession(org, 'Saturday', { day: 2 })
    await showAgenda(org)
    const first = await signedInPerson('First')
    await register(first, org.code)
    await change(first, org, (await ownTicket(first, org)).id, [full])
    const ada = await signedInPerson('Ada')
    await register(ada, org.code, org.dayTicket.id, { dates })
    const ticket = await ownTicket(ada, org)

    const { choices, changeable, version } = await choicesOf(ada, org, ticket.id)

    expect({ changeable, version }).toEqual({ changeable: true, version: 0 })
    expect(choices).toMatchObject([
      { title: 'Few', held: false, refusal: null, placesLeft: 5 },
      { title: 'Full', held: false, refusal: 'full', placesLeft: null },
      { title: 'Many', held: false, refusal: null, placesLeft: null, room: 'Hall B' },
      { title: 'Lunch', held: false, refusal: 'open', placesLeft: null },
      { title: 'Closing', held: true, refusal: null, placesLeft: null },
    ])
    expect(ticket.changesSessions).toBe(true)
  })

  it('never say how many chose a Session', async () => {
    const { org, ada, id } = await betweenTwo(24)

    const { choices } = await choicesOf(ada, org, id)

    expect(Object.keys(choices[0] ?? {}).sort()).toEqual(
      [
        'checkedIn',
        'day',
        'endsAt',
        'held',
        'id',
        'placesLeft',
        'refusal',
        'room',
        'started',
        'startsAt',
      ].concat('title'),
    )
  })

  it('are none to offer when all are open or have started', async () => {
    const org = await orgWithPublishedEvent({ timeZone: 'UTC' })
    await addSession(org, 'Yesterday')
    await addSession(org, 'Lunch', { day: 3, entry: 'open' })
    await showAgenda(org)
    const ada = await signedInPerson('Ada')
    await register(ada, org.code)
    await moveToDay(org, 2)

    expect(await ownTicket(ada, org)).toMatchObject({ changesSessions: false })
  })
})

describe('event.changeSessions', () => {
  it('takes and frees places at once, and keeps the QR code', async () => {
    const { org, pricing, interviews, ada, id } = await betweenTwo(1)
    const codes = () => call(event.ticketCodes, { code: org.code }, { context: ada })
    const before = await codes()

    expect(await change(ada, org, id, [pricing])).toEqual({ version: 1 })
    expect(await countsOf(org)).toEqual({ Pricing: 1, Interviews: 0 })

    expect(await change(ada, org, id, [interviews])).toEqual({ version: 2 })
    expect(await countsOf(org)).toEqual({ Pricing: 0, Interviews: 1 })
    expect(titlesOf(await ownTicket(ada, org))).toEqual(['Interviews'])

    await change(ada, org, id, [])
    expect(await countsOf(org)).toEqual({ Pricing: 0, Interviews: 0 })
    expect(await codes()).toEqual(before)
  })

  it('takes two at the same time, and any number in one without a limit', async () => {
    const { org, pricing, interviews, ada, id } = await betweenTwo()
    const bob = await signedInPerson('Bob')
    await register(bob, org.code)

    await change(ada, org, id, [pricing, interviews])
    await change(bob, org, (await ownTicket(bob, org)).id, [pricing])

    expect(await countsOf(org)).toEqual({ Pricing: 2, Interviews: 1 })
  })

  it('refuses one that filled up by name and changes nothing', async () => {
    const { org, pricing, interviews, ada, id } = await betweenTwo(1)
    await change(ada, org, id, [interviews])
    const bob = await signedInPerson('Bob')
    await register(bob, org.code)
    await change(bob, org, (await ownTicket(bob, org)).id, [pricing])

    await expect(change(ada, org, id, [pricing])).rejects.toMatchObject({
      code: 'SESSION_FULL',
      defined: true,
      message: 'Pricing is full now. Choose another, or leave it out.',
    })

    expect(titlesOf(await ownTicket(ada, org))).toEqual(['Interviews'])
    expect(await countsOf(org)).toEqual({ Pricing: 1, Interviews: 1 })
    // Its own place in a full Session isn't one it takes.
    await expect(change(ada, org, id, [interviews])).resolves.toEqual({ version: 1 })
  })

  it('gives the last place to one of two who want it at once', async () => {
    const { org, pricing, ada, id } = await betweenTwo(1)
    const bob = await signedInPerson('Bob')
    await register(bob, org.code)
    const bobs = await ownTicket(bob, org)

    const saves = await Promise.allSettled([
      change(ada, org, id, [pricing], 0),
      change(onOwnConnection(bob), org, bobs.id, [pricing], 0),
    ])

    expect(saves.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(await countsOf(org)).toMatchObject({ Pricing: 1 })
  })

  it('neither takes nor gives up one that has started', async () => {
    const org = await orgWithPublishedEvent({ timeZone: 'UTC' })
    const held = await addSession(org, 'Held')
    await showAgenda(org)
    const ada = await signedInPerson('Ada')
    await register(ada, org.code)
    const missed = await addSession(org, 'Missed', noon)
    const later = await addSession(org, 'Later', { day: 3 })
    const { id } = await ownTicket(ada, org)
    await moveToDay(org, 2)

    for (const [sessions, title] of [
      [[later], 'Held'],
      [[held, missed], 'Missed'],
    ] as const) {
      await expect(change(ada, org, id, [...sessions])).rejects.toMatchObject({
        code: 'SESSION_STARTED',
        message: `${title} has started, so it can't be changed any more.`,
      })
    }
    expect(await countsOf(org)).toEqual({ Held: 1, Missed: 0, Later: 0 })
    await change(ada, org, id, [held, later])
    expect(titlesOf(await ownTicket(ada, org))).toEqual(['Held', 'Later'])
  })

  it('keeps one that became open until it is given up, and then cannot take it again', async () => {
    const { org, pricing, interviews, ada, id } = await betweenTwo()
    await change(ada, org, id, [pricing])
    await open(org, pricing)

    await change(ada, org, id, [pricing, interviews])
    expect(titlesOf(await ownTicket(ada, org))).toEqual(['Interviews', 'Pricing'])

    await change(ada, org, id, [interviews])
    await expect(change(ada, org, id, [pricing, interviews])).rejects.toMatchObject({
      code: 'SESSION_NOT_OFFERED',
      defined: true,
    })
  })

  it('refuses a Session on another day, of another Event and one that is gone', async () => {
    const dates = ['2099-05-20']
    const org = await orgWithDayTicket(dates)
    const saturday = await addSession(org, 'Saturday', { day: 2 })
    await showAgenda(org)
    const other = await orgWithPublishedEvent()
    const theirs = await addSession(other, 'Theirs')
    const ada = await signedInPerson('Ada')
    await register(ada, org.code, org.dayTicket.id, { dates })
    const { id } = await ownTicket(ada, org)

    for (const session of [saturday, theirs, { id: 'gone' }]) {
      await expect(change(ada, org, id, [session])).rejects.toMatchObject({
        code: 'SESSION_NOT_OFFERED',
      })
    }
    expect(await countsOf(org)).toEqual({ Saturday: 0 })
    expect(await countsOf(other)).toEqual({ Theirs: 0 })
  })

  it('refuses a ticket that changed since it was opened', async () => {
    const { org, pricing, interviews, ada, id } = await betweenTwo()
    await change(ada, org, id, [pricing], 0)

    await expect(change(ada, org, id, [interviews], 0)).rejects.toMatchObject({
      code: 'REGISTRATION_CONFLICT',
      defined: true,
    })
    expect(titlesOf(await ownTicket(ada, org))).toEqual(['Pricing'])
  })

  it('works after details closed and after the Check-in at the entrance', async () => {
    const { org, pricing, ada, id } = await betweenTwo()
    await moveToDay(org, 0)
    await closeDetails(org, 7)
    await markCheckedIn(org.owner, id)

    expect(await ownTicket(ada, org)).toMatchObject({ edit: null, changesSessions: true })
    await change(ada, org, id, [pricing])

    expect(await ownTicket(ada, org)).toMatchObject({
      checkedIn: true,
      sessions: [{ title: 'Pricing' }],
    })
  })

  it('is closed while the agenda is hidden, to the Org too', async () => {
    const { org, pricing, ada, id } = await betweenTwo()
    await showAgenda(org, false)

    const refusal = { code: 'AGENDA_HIDDEN', defined: true }
    await expect(change(ada, org, id, [pricing])).rejects.toMatchObject(refusal)
    await expect(changeAsMember(org.owner, org, id, [pricing])).rejects.toMatchObject(refusal)
    await expect(choicesOf(ada, org, id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await ownTicket(ada, org)).toMatchObject({ changesSessions: false })
    expect(await readAsMember(org.owner, org, id)).toMatchObject({ changeable: false })
  })

  it.each([
    [
      'a cancelled ticket',
      'REGISTRATION_NOT_ACTIVE',
      ({ org, ada }: Awaited<ReturnType<typeof betweenTwo>>) => cancelOwnTicket(ada, org.code),
    ],
    [
      'a Cancelled Event',
      'EVENT_CANCELLED',
      async ({ org }: Awaited<ReturnType<typeof betweenTwo>>) =>
        cancelEvent(org.owner, org, await versionOf(org)),
    ],
    [
      'an ended Event',
      'EVENT_ENDED',
      ({ org }: Awaited<ReturnType<typeof betweenTwo>>) => moveEvent(org.owner, org.id, past),
    ],
  ])('is refused for %s', async (_, code, arrange) => {
    const arranged = await betweenTwo()
    const { org, pricing, ada, id } = arranged
    await arrange(arranged)

    await expect(change(ada, org, id, [pricing], 0)).rejects.toMatchObject({ code, defined: true })
    await expect(changeAsMember(org.owner, org, id, [pricing])).rejects.toMatchObject({ code })
  })

  it('is refused for a ticket that isn’t paid yet', async () => {
    const org = await orgWithPaidTicketType()
    const workshop = await addSession(org, 'Workshop')
    await showAgenda(org)
    const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }
    await buy(buyer, org)
    const input = { orgSlug: org.slug, code: org.code }
    const { items } = await call(event.listRegistrations, input, { context: org.owner })
    const id = items[0]?.id ?? ''

    await expect(change(buyer, org, id, [workshop], 0)).rejects.toMatchObject({
      code: 'REGISTRATION_NOT_ACTIVE',
    })
  })
})

describe('who changes a ticket’s Sessions', () => {
  it('is its Buyer until it is claimed, then whoever claimed it, and nobody else', async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const workshop = await addSession(org, 'Workshop')
    await showAgenda(org)
    const { buyer, attendee } = await orderForOthers(org)
    const stranger = await signedInPerson('Stranger')
    const tickets = await ticketsOf(buyer, org)
    const [, graces, lins] = tickets
    if (!graces || !lins) throw new Error('Missing tickets')

    expect(tickets.map(({ changesSessions }) => changesSessions)).toEqual([true, false, true])
    await change(buyer, org, lins.id, [])
    await expect(change(buyer, org, graces.id, [])).rejects.toMatchObject({
      code: 'TICKET_NOT_EDITABLE',
      defined: true,
    })
    await expect(choicesOf(buyer, org, graces.id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await countsOf(org)).toEqual({ Workshop: 2 })

    await change(attendee, org, graces.id, [])
    expect(await countsOf(org)).toEqual({ Workshop: 1 })

    for (const outsider of [attendee, stranger, org.owner]) {
      const refused = { code: 'NOT_FOUND' }
      await expect(change(outsider, org, lins.id, [workshop])).rejects.toMatchObject(refused)
      await expect(choicesOf(outsider, org, lins.id)).rejects.toMatchObject(refused)
    }
    expect(await countsOf(org)).toEqual({ Workshop: 1 })
  })

  it.each(refusals('FORBIDDEN'))('for any ticket, as %s: %s', async (caller, refusal) => {
    const { org, pricing, id } = await betweenTwo()
    const context = await contextOf(caller, org)

    if (refusal) {
      await expect(changeAsMember(context, org, id, [pricing])).rejects.toMatchObject({
        code: refusal,
      })
      expect(await countsOf(org)).toMatchObject({ Pricing: 0 })
    } else {
      expect(await changeAsMember(context, org, id, [pricing])).toEqual({ version: 1 })
      expect(await countsOf(org)).toMatchObject({ Pricing: 1 })
    }
    const read = readAsMember(context, org, id)
    if (refusal && refusal !== 'FORBIDDEN')
      await expect(read).rejects.toMatchObject({ code: refusal })
    else await expect(read).resolves.toMatchObject({ choices: [{}, { title: 'Pricing' }] })
  })

  it('is never another Org’s owner, through their own Org or Event', async () => {
    const { org, pricing, id } = await betweenTwo()
    const other = await orgWithPublishedEvent()

    for (const as of [other, { ...other, code: org.code }]) {
      const refused = { code: 'NOT_FOUND' }
      await expect(readAsMember(other.owner, as, id)).rejects.toMatchObject(refused)
      await expect(changeAsMember(other.owner, as, id, [pricing])).rejects.toMatchObject(refused)
    }
    expect(await countsOf(org)).toEqual({ Pricing: 0, Interviews: 0 })
  })
})
