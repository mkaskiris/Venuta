import { call } from '@orpc/server'
import type { Session } from '@venuta/core'
import type { SessionInput } from '@venuta/core/rules'
import { InMemoryMailer } from '@venuta/core/testing'
import { describe, expect, it } from 'vitest'
import { emailOf, onOwnConnection, signedInPerson } from '#/testing/auth'
import {
  addFreeTicketType,
  addSession,
  alwaysOnSale,
  buy,
  cancelOwnTicket,
  chosenCounts,
  moveEvent,
  moveToDay,
  orderNamedTickets,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  type PublishedOrg,
  past,
  placeOrder,
  register,
  sessionsOnTickets,
  showAgenda,
  vip,
  wholeEvent,
} from '#/testing/event'
import { guestEmail } from '#/testing/guests'
import { checkoutCompleted, checkoutExpired, deliverStripeWebhook } from '#/testing/payments'
import { event } from './event.router'

const picks = (count: number) => ({ kind: 'sessions', count }) as const
const later = { startsAt: '14:00', endsAt: '15:30' }

/** A shown agenda with a Workshop, its Event in UTC, and what the owner's changes to it email. */
async function orgWithWorkshop(org?: PublishedOrg) {
  const own = org ?? (await orgWithPublishedEvent({ timeZone: 'UTC' }))
  const workshop = await addSession(own, 'Workshop')
  await showAgenda(own)
  const mailer = new InMemoryMailer()
  const context = { ...own.owner, mailer }
  const target = { orgSlug: own.slug, code: own.code, sessionId: workshop.id }
  return {
    ...own,
    workshop,
    mailer,
    change: (change: Partial<SessionInput>, emailHolders?: boolean, version = workshop.version) =>
      call(
        event.updateSession,
        { ...target, version, session: { ...inputOf(workshop), ...change }, emailHolders },
        { context },
      ),
    remove: (version = workshop.version) =>
      call(event.deleteSession, { ...target, version }, { context }),
  }
}

function inputOf({ performers, ...session }: Session): SessionInput {
  return { ...session, performerIds: performers.map(({ id }) => id) }
}

/** `orgWithWorkshop` that sells a paid Ticket Type, named after the ticket holders if `namedTickets`. */
async function paidOrgWithWorkshop(namedTickets = false) {
  const paid = await orgWithPaidTicketType({ timeZone: 'UTC', namedTickets })
  return { ...paid, ...(await orgWithWorkshop(paid)) }
}

async function holderOf(org: PublishedOrg) {
  const person = await signedInPerson('Ada')
  await register(person, org.code)
  return person
}

const recipients = ({ sent }: InMemoryMailer) =>
  sent.flatMap(({ to }) => to.map(({ email }) => email)).sort()

describe('moving a Session', () => {
  it.each([
    [{ day: 2 }, 'Thursday 21 May 2099, 10:00', 'Wednesday 20 May 2099, 10:00'],
    [{ startsAt: '09:30' }, 'Wednesday 20 May 2099, 09:30', 'Wednesday 20 May 2099, 10:00'],
    [{ endsAt: '01:00' }, 'Thursday 21 May 2099, 01:00', '11:00'],
  ])('to %o emails its holder both times and keeps their place', async (moved, now, was) => {
    const org = await orgWithWorkshop()
    const ada = await holderOf(org)

    await expect(org.change(moved)).resolves.toMatchObject({ ...moved, chosenCount: 1 })

    const [email] = org.mailer.sent
    expect(recipients(org.mailer)).toEqual([await emailOf(ada)])
    expect(email?.subject).toBe('New time for Workshop at Tech Summit')
    const [current, before] = email?.text?.split('Was') ?? []
    expect(current).toContain(now)
    expect(before).toContain(was)
    expect(email?.html).toContain(`/my-tickets?event=${org.eventSlug}`)
    expect(await sessionsOnTickets(ada, org)).toEqual([['Workshop']])
  })

  it('emails nobody when the organizer turns it off', async () => {
    const org = await paidOrgWithWorkshop()
    const ada = await holderOf(org)
    await buy(await signedInPerson('Buyer'), org)

    await expect(org.change(later, false)).resolves.toMatchObject(later)

    expect(org.mailer.sent).toEqual([])
    expect(await sessionsOnTickets(ada, org)).toEqual([['Workshop']])
  })

  it.each([
    { title: 'Masterclass' },
    { room: 'Hall B' },
    { description: 'Bring a laptop.' },
    { places: 5 },
    { entry: 'open' as const },
  ])('is not what a change to %o is, so nobody is emailed', async (change) => {
    const org = await orgWithWorkshop()
    await holderOf(org)

    await org.change(change)

    expect(org.mailer.sent).toEqual([])
  })

  it('is not what a change of only the line-up is', async () => {
    const org = await orgWithWorkshop()
    await holderOf(org)
    const { id } = await call(
      event.addPerformer,
      { orgSlug: org.slug, code: org.code, performer: { kind: 'speaker', name: 'Grace' } },
      { context: org.owner },
    )

    await expect(org.change({ performerIds: [id] })).resolves.toMatchObject({
      performers: [{ name: 'Grace' }],
    })

    expect(org.mailer.sent).toEqual([])
  })

  it('with the whole Event sends none of these emails', async () => {
    const org = await orgWithWorkshop()
    await holderOf(org)
    const { shortCode: code, version } = await call(
      event.get,
      { orgSlug: org.slug, code: org.code },
      { context: org.owner },
    )
    const input = {
      title: 'Tech Summit',
      description: 'Talks and workshops.',
      startsAt: '2099-06-20T09:00',
      endsAt: '2099-06-20T17:00',
      timeZone: 'UTC',
      location: { kind: 'in_person', venueName: 'Megaron', address: 'Athens' } as const,
      currency: 'EUR' as const,
    }
    await call(
      event.update,
      { orgSlug: org.slug, code, version, event: input },
      { context: { ...org.owner, mailer: org.mailer } },
    )

    expect(org.mailer.sent.map(({ subject }) => subject)).toEqual([
      expect.not.stringContaining('Workshop'),
    ])
  })
})

describe('deleting a Session', () => {
  it('frees its places, and links its holder to choose another when their ticket can', async () => {
    const org = await orgWithWorkshop()
    await addSession(org, 'Panel', later)
    await addSession(org, 'Demo', later)
    const ada = await holderOf(org)
    expect(await sessionsOnTickets(ada, org)).toEqual([['Workshop']])

    await org.remove()

    expect(recipients(org.mailer)).toEqual([await emailOf(ada)])
    const [email] = org.mailer.sent
    expect(email?.subject).toBe('Workshop at Tech Summit is off')
    expect(email?.text).toContain('Wednesday 20 May 2099, 10:00')
    expect(email?.text).toContain('Choose another Session')
    expect(email?.html).toContain(`/my-tickets?event=${org.eventSlug}`)
    expect(await sessionsOnTickets(ada, org)).toEqual([[]])
  })

  it('offers no other when the ticket has every one it can have', async () => {
    const org = await orgWithWorkshop()
    await addSession(org, 'Panel', later)
    await addSession(org, 'Lunch', { startsAt: '12:00', endsAt: '13:00', entry: 'open' })
    await holderOf(org)
    // The next holder gets its only place.
    await addSession(org, 'Full', { startsAt: '16:00', endsAt: '17:00', places: 1 })
    await holderOf(org)

    await org.remove()

    expect(org.mailer.sent).toHaveLength(2)
    for (const { text } of org.mailer.sent) {
      expect(text).toContain('View your ticket')
      expect(text).not.toContain('another Session')
    }
  })

  it('lets a ticket for a number of Sessions pick one more', async () => {
    const org = await orgWithWorkshop()
    const panel = await addSession(org, 'Panel', later)
    const demo = await addSession(org, 'Demo', { startsAt: '16:00', endsAt: '17:00' })
    const type = await addFreeTicketType(org, null, { name: 'Pick 2', admits: picks(2) })
    const ada = await signedInPerson('Ada')
    const sessions = [org.workshop, panel]
    await register(ada, org.code, type.id, { admits: picks(2), sessions })

    await org.remove()

    expect(org.mailer.sent[0]?.text).toContain('Choose another Session')
    const { tickets } = await call(event.getTickets, { code: org.code }, { context: ada })
    const input = { code: org.code, registrationId: tickets[0]?.id ?? '' }
    const { version } = await call(event.sessionChoices, input, { context: ada })
    const sessionIds = [panel.id, demo.id]
    await call(event.changeSessions, { ...input, version, sessionIds }, { context: ada })
    expect(await sessionsOnTickets(ada, org)).toEqual([['Panel', 'Demo']])
  })

  it('lets its unpaid Order still be paid, with one Session left to pick', async () => {
    const org = await paidOrgWithWorkshop()
    const panel = await addSession(org, 'Panel', later)
    const demo = await addSession(org, 'Demo', { startsAt: '16:00', endsAt: '17:00' })
    const { id: ticketTypeId } = await call(
      event.addTicketType,
      {
        orgSlug: org.slug,
        code: org.code,
        ticketType: { ...vip, ...alwaysOnSale, name: 'Pick 2', capacity: null, admits: picks(2) },
      },
      { context: org.owner },
    )
    const ada = await signedInPerson('Ada')
    const sessions = [[org.workshop, panel]]
    const { checkoutId } = await buy(ada, org, {
      tickets: [{ ticketTypeId, admits: picks(2), quantity: 1, sessions }],
    })

    await org.remove()
    await deliverStripeWebhook(checkoutCompleted(org.accountId, checkoutId), new InMemoryMailer())

    expect(await sessionsOnTickets(ada, org)).toEqual([['Panel']])
    const { tickets } = await call(event.getTickets, { code: org.code }, { context: ada })
    const input = { code: org.code, registrationId: tickets[0]?.id ?? '' }
    const { version } = await call(event.sessionChoices, input, { context: ada })
    const sessionIds = [panel.id, demo.id]
    await call(event.changeSessions, { ...input, version, sessionIds }, { context: ada })
    expect(await sessionsOnTickets(ada, org)).toEqual([['Panel', 'Demo']])
  })
})

describe.each([
  ['moving', (org: Workshop) => org.change(later)],
  ['deleting', (org: Workshop) => org.remove()],
] as const)('%s a Session', (kind, change) => {
  it('emails someone with two tickets once', async () => {
    const org = await orgWithWorkshop()
    const ada = await signedInPerson('Ada')
    const tickets = [{ ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 2 }]
    await placeOrder(ada, { code: org.code, tickets })

    await change(org)

    expect(recipients(org.mailer)).toEqual([await emailOf(ada)])
  })

  it('emails the Attendee of a named ticket, not its Buyer', async () => {
    const org = await orgWithWorkshop(await orgWithPublishedEvent({ namedTickets: true }))
    const [lin, mia] = [guestEmail('lin'), guestEmail('mia')]
    await orderNamedTickets(org, [
      { name: 'Lin', email: lin },
      { name: 'Lin again', email: lin },
      { name: 'Mia', email: mia },
    ])

    await change(org)

    expect(recipients(org.mailer)).toEqual([lin, mia])
  })

  it('emails neither a cancelled ticket nor an expired Order', async () => {
    const org = await paidOrgWithWorkshop()
    const { checkoutId } = await buy(await signedInPerson('Buyer'), org)
    await deliverStripeWebhook(checkoutExpired(org.accountId, checkoutId), new InMemoryMailer())
    await cancelOwnTicket(await holderOf(org), org.code)

    await change(org)

    expect(org.mailer.sent).toEqual([])
  })

  it('tells the Buyer of an unpaid Order once that it isn’t paid yet, and not its guests', async () => {
    const org = await paidOrgWithWorkshop(true)
    const buyer = await signedInPerson('Buyer')
    const attendees = ['lin', 'mia'].map((name) => ({ name, email: guestEmail(name) }))
    await buy(buyer, org, {
      tickets: [{ ticketTypeId: org.paidTicketTypeId, admits: wholeEvent, quantity: 2, attendees }],
    })
    expect(await chosenCounts(org)).toEqual({ Workshop: 2 })

    await change(org)

    expect(recipients(org.mailer)).toEqual([await emailOf(buyer)])
    const [email] = org.mailer.sent
    expect(email?.subject).toContain('Workshop')
    expect(email?.text).toContain("Your order hasn't been paid yet")
    expect(email?.html).not.toContain('/my-tickets')
  })

  it('tells a Buyer who also holds a ticket for it only about that ticket', async () => {
    const org = await paidOrgWithWorkshop()
    const ada = await holderOf(org)
    await buy(ada, org, { repeat: true })
    expect(await chosenCounts(org)).toEqual({ Workshop: 2 })

    await change(org)

    expect(recipients(org.mailer)).toEqual([await emailOf(ada)])
    expect(org.mailer.sent[0]?.html).toContain('/my-tickets')
    expect(org.mailer.sent[0]?.text).not.toContain("hasn't been paid")
  })

  it.each([
    ['the entrance', null, false],
    ['another Session', 'demo', false],
    // Deleting it deletes that Check-in, so the guest can claim the ticket again.
    ['that Session only', 'workshop', kind === 'deleting'],
  ] as const)('links a guest checked in at %s only if they can claim', async (_, door, linked) => {
    const org = await orgWithWorkshop(
      await orgWithPublishedEvent({ timeZone: 'UTC', namedTickets: true }),
    )
    const demo = await addSession(org, 'Demo', { startsAt: '16:00', endsAt: '17:00' })
    const [lin, mia] = [guestEmail('lin'), guestEmail('mia')]
    await orderNamedTickets(org, [
      { name: 'Lin', email: lin },
      { name: 'Mia', email: mia },
    ])
    const { items } = await call(
      event.listRegistrations,
      { orgSlug: org.slug, code: org.code },
      { context: org.owner },
    )
    const seat = items.find(({ name }) => name === 'Lin')
    if (!seat) throw new Error('No seat')
    await call(
      event.checkIn,
      {
        orgSlug: org.slug,
        code: org.code,
        registrationId: seat.id,
        version: seat.version,
        sessionId: door ? { demo, workshop: org.workshop }[door].id : undefined,
      },
      { context: org.owner },
    )

    await change(org)

    const withLink = org.mailer.sent.filter(({ html }) => html.includes('/my-tickets'))
    expect(recipients(org.mailer)).toEqual([lin, mia])
    expect(withLink.flatMap(({ to }) => to.map(({ email }) => email)).sort()).toEqual(
      linked ? [lin, mia] : [mia],
    )
  })

  it('emails only once the change is saved', async () => {
    const org = await orgWithWorkshop()
    await holderOf(org)
    const seen: string[][] = []
    const send = org.mailer.send.bind(org.mailer)
    org.mailer.send = async (message) => {
      const context = onOwnConnection(org.owner)
      const listed = await call(event.sessions, { orgSlug: org.slug, code: org.code }, { context })
      seen.push(listed.map(({ startsAt }) => startsAt))
      return send(message)
    }

    await change(org)

    expect(seen).toEqual([kind === 'moving' ? [later.startsAt] : []])
  })

  it('emails nobody while the agenda is hidden', async () => {
    const org = await orgWithWorkshop()
    await holderOf(org)
    await showAgenda(org, false)

    await change(org)

    expect(org.mailer.sent).toEqual([])
  })

  it('emails nobody once it ended', async () => {
    const org = await orgWithWorkshop()
    await holderOf(org)
    await moveToDay(org, 2)

    await change(org)

    expect(org.mailer.sent).toEqual([])
  })

  it('emails nobody when it is refused', async () => {
    const org = await orgWithWorkshop()
    await holderOf(org)
    await org.change({ room: 'Hall B' })

    await expect(change(org)).rejects.toMatchObject({ code: 'SESSION_CONFLICT' })
    await moveEvent(org.owner, org.id, past)
    await expect(change(org)).rejects.toMatchObject({ code: 'EVENT_ENDED' })

    expect(org.mailer.sent).toEqual([])
    expect(await chosenCounts(org)).toEqual({ Workshop: 1 })
  })
})

type Workshop = Awaited<ReturnType<typeof orgWithWorkshop>>
