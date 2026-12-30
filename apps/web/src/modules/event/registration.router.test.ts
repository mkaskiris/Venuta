import { randomUUID } from 'node:crypto'
import { call } from '@orpc/server'
import type { OrderTickets } from '@venuta/core'
import { InMemoryMailer } from '@venuta/core/testing'
import { schema } from '@venuta/db'
import { and, eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EventFormInput } from '#/modules/event/event-input'
import { profile } from '#/modules/identity/profile.router'
import type { ORPCContext } from '#/orpc/procedures'
import {
  authPost,
  contextOf,
  createTestAuth,
  emailOf,
  newSignUp,
  onOwnConnection,
  ownedOrg,
  personByEmail,
  refusals,
  sentTo,
  signedInMember,
  signedInPerson,
  signUpVerifiedAndSignIn,
  testContext,
} from '#/testing/auth'
import {
  addFreeTicketType,
  buy,
  cancelEvent,
  cancelOwnTicket,
  cancelTicket,
  markCheckedIn,
  moveEvent,
  orderForOthers,
  orderNamedTickets,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  type PublishedEventInput,
  type PublishedOrg,
  past,
  publish,
  register,
  running,
  summit,
  ticketTypesOf,
  versionOf,
} from '#/testing/event'
import { guestEmail, guestNamed } from '#/testing/guests'
import { checkoutCompleted, checkoutExpired, deliverStripeWebhook } from '#/testing/payments'
import { event } from './event.router'

const joinLink = 'https://meet.example.com/summit'

function ticketsOf(context: ORPCContext, code: string) {
  return call(event.getTickets, { code }, { context })
}

function viewOf(context: ORPCContext, code: string) {
  return call(event.getPublished, { code }, { context })
}

function registrationsOf(context: ORPCContext, eventId: string) {
  return context
    .getDb()
    .select()
    .from(schema.registration)
    .where(eq(schema.registration.eventId, eventId))
    .orderBy(schema.registration.id)
}

async function registeredCountOf(context: ORPCContext, eventId: string) {
  const [ticket] = await context
    .getDb()
    .select({ count: schema.ticketType.registeredCount })
    .from(schema.ticketType)
    .where(eq(schema.ticketType.eventId, eventId))
  return ticket?.count
}

/** `text` with every run of white space, such as a line wrap, as one space. */
function spaced(text: string | undefined) {
  return text?.replace(/\s+/g, ' ')
}

/** An Org's Published Event with Ada and Bob registered, and Carol's cancelled Registration. */
async function withAttendees(input: PublishedEventInput = {}) {
  const org = await orgWithPublishedEvent(input)
  const [ada, bob, carol] = await Promise.all(
    ['Ada', 'Bob', 'Carol'].map((name) => signedInPerson(name)),
  )
  if (!ada || !bob || !carol) throw new Error('Not signed in')
  for (const attendee of [ada, bob, carol]) await register(attendee, org.code)
  await cancelOwnTicket(carol, org.code)
  const emails = await Promise.all([ada, bob, carol].map(emailOf))
  return { org, ada, emails }
}

function signedOut() {
  return testContext(createTestAuth())
}

describe('Name every ticket', () => {
  const guest = guestNamed('Grace')

  it.each([
    [undefined, 'ATTENDEE_REQUIRED', 1],
    [[guest], 'ATTENDEE_REQUIRED', 2],
  ] as const)('refuses invalid attendees %j without taking seats', async (attendees, code, ticket) => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const buyer = await signedInPerson('Buyer')
    const tickets = [
      {
        ticketTypeId: org.ticketTypeId,
        dates: null,
        quantity: 2,
        attendees: attendees && [...attendees],
      },
    ]
    await expect(
      call(event.register, { code: org.code, tickets }, { context: buyer }),
    ).rejects.toMatchObject({
      code,
      defined: true,
      message: expect.stringContaining(`Ticket ${ticket}`),
      data: { ticket },
    })
    expect(await registrationsOf(buyer, org.id)).toEqual([])
    expect(await registeredCountOf(buyer, org.id)).toBe(0)
  })

  it.each([
    { name: '', email: guest.email },
    { name: guest.name, email: '' },
  ])('rejects an incomplete Attendee %j', async (attendee) => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const tickets = [
      { ticketTypeId: org.ticketTypeId, dates: null, quantity: 1, attendees: [attendee] },
    ]
    await expect(
      call(event.register, { code: org.code, tickets }, { context: org.owner }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    expect(await registrationsOf(org.owner, org.id)).toEqual([])
  })

  it('refuses a stale checkout instead of discarding names when the switch turns off', async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const tickets = [
      { ticketTypeId: org.ticketTypeId, dates: null, quantity: 1, attendees: [guest] },
    ]
    await call(
      event.update,
      {
        orgSlug: org.slug,
        code: org.code,
        version: org.current.version,
        event: { ...summit, namedTickets: false },
      },
      { context: org.owner },
    )
    await expect(
      call(event.register, { code: org.code, tickets }, { context: org.owner }),
    ).rejects.toMatchObject({ code: 'EVENT_CONFLICT' })
    expect(await registrationsOf(org.owner, org.id)).toEqual([])
  })

  it('preserves unnamed tickets and requires names on a repeat Order once enabled', async () => {
    const org = await orgWithPublishedEvent()
    const buyer = await signedInPerson('Ada')
    const line = { ticketTypeId: org.ticketTypeId, dates: null, quantity: 2 }
    await call(event.register, { code: org.code, tickets: [line] }, { context: buyer })
    await call(
      event.update,
      {
        orgSlug: org.slug,
        code: org.code,
        version: org.current.version,
        event: { ...summit, namedTickets: true },
      },
      { context: org.owner },
    )
    const again = { code: org.code, repeat: true }
    await expect(
      call(event.register, { ...again, tickets: [line] }, { context: buyer }),
    ).rejects.toMatchObject({ code: 'ATTENDEE_REQUIRED' })
    await call(
      event.register,
      { ...again, tickets: [{ ...line, quantity: 1, attendees: [guest] }] },
      { context: buyer },
    )
    expect((await registrationsOf(buyer, org.id)).map((row) => row.attendeeName).sort()).toEqual([
      'Ada',
      'Grace',
      null,
    ])
  })

  it('emails each other Attendee privately with the tickets link and the Buyer’s Profile name', async () => {
    const org = await orgWithPublishedEvent({
      namedTickets: true,
      location: { kind: 'online', url: joinLink },
    })
    const buyer = await signedInPerson('Ada')
    await call(profile.update, { name: 'Ada King' }, { context: buyer })
    const email = await emailOf(buyer)
    const attendees = [
      guest,
      { name: 'Ada', email: email.toUpperCase() },
      { name: 'Lin', email: guestEmail('lin').toUpperCase() },
    ]
    const mailer = new InMemoryMailer()
    await call(
      event.register,
      {
        code: org.code,
        tickets: [{ ticketTypeId: org.ticketTypeId, dates: null, quantity: 3, attendees }],
      },
      { context: { ...buyer, mailer } },
    )
    expect(mailer.sent).toHaveLength(3)
    expect(sentTo(mailer, email)[0]?.text).toContain('Grace')
    for (const to of [guest.email, guestEmail('lin')]) {
      const [message] = sentTo(mailer, to)
      expect(message?.to).toEqual([{ email: to }])
      expect(message?.subject).toContain('Tech Summit')
      expect(message?.text).toContain('Ada King')
      expect(message?.text).toContain(`${buyer.baseUrl}/my-tickets?event=${org.eventSlug}`)
      expect(spaced(message?.text)).toContain(
        'Sign in with this email address to get the join link.',
      )
      expect(message?.text).toContain('Wednesday 20 May 2099, 09:00')
      expect(message?.text).toContain('help@acme.example')
      expect(message?.replyTo).toEqual({ email: 'help@acme.example' })
      expect(JSON.stringify(message)).not.toContain(joinLink)
      expect(message?.attachments).toBeUndefined()
    }
  })

  it('links only the Buyer by email and keeps every name after the switch turns off', async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const buyer = await signedInPerson('Buyer')
    const email = await emailOf(buyer)
    const person = await personByEmail(buyer.getDb(), email)
    const other = await signedInPerson('Grace')
    const grace = { ...guest, email: await emailOf(other) }
    const attendees = [grace, { name: 'Buyer on badge', email: email.toUpperCase() }]
    await call(
      event.register,
      {
        code: org.code,
        tickets: [{ ticketTypeId: org.ticketTypeId, dates: null, quantity: 2, attendees }],
      },
      { context: buyer },
    )
    expect(await registrationsOf(buyer, org.id)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          personId: null,
          attendeeName: 'Grace',
          attendeeEmail: grace.email,
        }),
        expect.objectContaining({
          personId: person?.id,
          attendeeName: 'Buyer on badge',
          attendeeEmail: email,
        }),
      ]),
    )
    const key = { orgSlug: org.slug, code: org.code }
    await call(
      event.update,
      { ...key, version: org.current.version, event: { ...summit, namedTickets: false } },
      { context: org.owner },
    )
    const listed = await call(event.listRegistrations, key, { context: org.owner })
    expect(listed.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ...grace, unclaimed: true }),
        expect.objectContaining({ name: 'Buyer on badge', email }),
      ]),
    )
  })

  it('sells several tickets to one email in an Order, and more to one that has a live ticket', async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const mailer = new InMemoryMailer()
    const buyer = { ...(await signedInPerson('Buyer')), mailer }
    const me = { name: 'Buyer', email: await emailOf(buyer) }
    const upper = { ...guest, email: guest.email.toUpperCase() }
    const order = (attendees: { name: string; email: string }[], repeat: boolean) =>
      call(
        event.register,
        {
          code: org.code,
          repeat,
          tickets: [
            { ticketTypeId: org.ticketTypeId, dates: null, quantity: attendees.length, attendees },
          ],
        },
        { context: buyer },
      )

    await order([me, me, guest, upper], false)
    await order([me, guest], true)

    const rows = await registrationsOf(buyer, org.id)
    expect(rows.filter((row) => row.attendeeEmail === me.email && row.personId)).toHaveLength(3)
    expect(rows.filter((row) => row.attendeeEmail === guest.email)).toHaveLength(3)
    expect(new Set(rows.map((row) => row.checkInToken)).size).toBe(6)
    expect(sentTo(mailer, guest.email)).toHaveLength(3)
    // The confirmation has one of the Buyer's codes, and says where the other is.
    expect(spaced(sentTo(mailer, me.email)[0]?.text)).toContain(
      'Buyer General admission · Its QR code is in My tickets',
    )
  })
})

describe('editing an unclaimed ticket', () => {
  const guest = guestNamed('Grace')
  const lin = guestNamed('Lin')

  type Attendee = { name: string; email: string }

  function editAttendee(
    context: ORPCContext,
    code: string,
    ticket: { id: string; version: number },
    attendee: Attendee,
  ) {
    return call(
      event.editTicket,
      { code, registrationId: ticket.id, version: ticket.version, attendee, answers: [] },
      { context },
    )
  }

  /** The owner's Order of named tickets for `attendees`, with the mail it sent cleared. */
  async function orderedFor(attendees: Attendee[]) {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    await orderNamedTickets(org, attendees)
    org.mailer.clear()
    const rows = await registrationsOf(org.owner, org.id)
    const ticketOf = (email: string) => {
      const found = rows.find((row) => row.attendeeEmail === email)
      if (!found) throw new Error(`No ticket for ${email}`)
      return found
    }
    return { org, ticketOf }
  }

  async function rowOf(context: ORPCContext, id: string) {
    const [row] = await context
      .getDb()
      .select()
      .from(schema.registration)
      .where(eq(schema.registration.id, id))
    return row
  }

  async function tokenOf(context: ORPCContext, id: string) {
    const token = (await rowOf(context, id))?.checkInToken
    if (!token) throw new Error(`No ticket ${id}`)
    return token
  }

  it('lets the Buyer name an unnamed ticket and emails only its Attendee', async () => {
    const org = await orgWithPublishedEvent()
    const buyer = await signedInPerson('Ada')
    await call(profile.update, { name: 'Ada King' }, { context: buyer })
    const tickets = [{ ticketTypeId: org.ticketTypeId, dates: null, quantity: 2 }]
    await call(event.register, { code: org.code, tickets }, { context: buyer })
    const listed = (await ticketsOf(buyer, org.code)).tickets
    expect(listed).toMatchObject([
      { own: true, edit: null },
      { own: false, attendeeName: null, edit: { version: 0, email: null } },
    ])
    const unnamed = listed?.[1]
    if (!unnamed?.edit) throw new Error('No editable ticket')
    const token = await tokenOf(buyer, unnamed.id)
    const mailer = new InMemoryMailer()

    const saved = await editAttendee(
      { ...buyer, mailer },
      org.code,
      { id: unnamed.id, version: unnamed.edit.version },
      { name: ' Grace ', email: ` ${guest.email.toUpperCase()} ` },
    )

    expect(saved).toEqual({ version: 1 })
    expect((await ticketsOf(buyer, org.code)).tickets[1]).toMatchObject({
      attendeeName: guest.name,
      edit: { version: 1, email: guest.email },
    })
    expect(await rowOf(buyer, unnamed.id)).toMatchObject({
      personId: null,
      attendeeEmailChanges: 1,
    })
    expect(await tokenOf(buyer, unnamed.id)).not.toBe(token)
    expect(mailer.sent).toHaveLength(1)
    const [message] = sentTo(mailer, guest.email)
    expect(message?.inlineImages).toHaveLength(1)
    expect(message?.subject).toBe('Ada King got you a ticket for Tech Summit')
    const text = spaced(message?.text)
    expect(text).toContain(
      "Ada King got it for you. Show this code at the entrance; you don't need an account.",
    )
    expect(text).toContain('Wednesday 20 May 2099, 09:00')
    expect(text).toContain('Megaron')
    expect(text).toContain('https://www.google.com/maps/search/')
    expect(text).toContain('help@acme.example')
    expect(message?.replyTo).toEqual({ email: 'help@acme.example' })
    expect(text).toContain(`${buyer.baseUrl}/my-tickets?event=${org.eventSlug}`)
  })

  it('moves a named ticket to a new address, which alone can claim it', async () => {
    const services = createTestAuth()
    const old = newSignUp('Grace')
    const renamed = newSignUp('Lin')
    const { org, ticketOf } = await orderedFor([{ name: old.name, email: old.email }])
    const ticket = ticketOf(old.email)

    await editAttendee(org.owner, org.code, ticket, { name: renamed.name, email: renamed.email })
    const moved = await tokenOf(org.owner, ticket.id)
    expect(moved).not.toBe(ticket.checkInToken)

    expect(org.mailer.sent.map((message) => message.to)).toEqual([[{ email: renamed.email }]])
    expect(org.mailer.sent[0]?.inlineImages).toHaveLength(1)
    await signUpVerifiedAndSignIn(services.auth, services.mailer, old)
    expect(await rowOf(org.owner, ticket.id)).toMatchObject({
      personId: null,
      attendeeName: renamed.name,
      attendeeEmail: renamed.email,
      version: 1,
      attendeeEmailChanges: 1,
      checkInToken: moved,
    })
    await signUpVerifiedAndSignIn(services.auth, services.mailer, renamed)
    const person = await personByEmail(services.db, renamed.email)
    expect(await rowOf(org.owner, ticket.id)).toMatchObject({ personId: person?.id })
  })

  it('keeps the online invitation without a code and sends nothing on claim', async () => {
    const org = await orgWithPublishedEvent({
      namedTickets: true,
      location: { kind: 'online', url: 'https://meet.example.com/summit' },
    })
    await orderNamedTickets(org, [guest])
    const [ticket] = await registrationsOf(org.owner, org.id)
    if (!ticket) throw new Error('Missing ticket')
    org.mailer.clear()
    const input = newSignUp('Lin')
    await editAttendee(org.owner, org.code, ticket, { name: input.name, email: input.email })
    expect(org.mailer.sent).toMatchObject([{ to: [{ email: input.email }] }])
    expect(org.mailer.sent[0]?.inlineImages).toBeUndefined()
    const { auth, mailer } = createTestAuth()
    await signUpVerifiedAndSignIn(auth, mailer, input)
    expect(mailer.sent.some((message) => message.text?.includes(org.eventSlug))).toBe(false)
  })

  it('changes only the name without emailing or counting an email change', async () => {
    const { org, ticketOf } = await orderedFor([guest])
    const ticket = ticketOf(guest.email)

    await editAttendee(org.owner, org.code, ticket, { name: 'Grace Hopper', email: guest.email })

    expect(await rowOf(org.owner, ticket.id)).toMatchObject({
      attendeeName: 'Grace Hopper',
      version: 1,
      attendeeEmailChanges: 0,
      checkInToken: ticket.checkInToken,
    })
    expect(org.mailer.sent).toEqual([])
  })

  it.each([
    ['claimed', 'TICKET_NOT_EDITABLE'],
    ['pending', 'TICKET_NOT_EDITABLE'],
    ['cancelled', 'TICKET_NOT_EDITABLE'],
    ['ended', 'REGISTRATION_CLOSED'],
  ] as const)('refuses an edit to a %s ticket', async (state, code) => {
    const org = await orgWithPaidTicketType({ namedTickets: true })
    const context = org.owner
    const email = state === 'claimed' ? await emailOf(context) : guest.email
    const ticketTypeId = state === 'pending' ? org.paidTicketTypeId : org.ticketTypeId
    await orderNamedTickets(org, [{ ...guest, email }], ticketTypeId)
    const [ticket] = await registrationsOf(context, org.id)
    if (!ticket) throw new Error('No ticket')
    if (state === 'cancelled') {
      await call(
        event.cancelAttendeeRegistration,
        { orgSlug: org.slug, code: org.code, registrationId: ticket.id },
        { context },
      )
    }
    if (state === 'ended') await moveEvent(context, org.id, past)
    org.mailer.clear()

    await expect(editAttendee(context, org.code, ticket, lin)).rejects.toMatchObject({
      code,
      defined: true,
    })
    expect(await rowOf(context, ticket.id)).toMatchObject({
      version: 0,
      attendeeEmail: email,
      checkInToken: ticket.checkInToken,
    })
    expect(org.mailer.sent).toEqual([])
  })

  it('refuses an edit from an older version without changing the ticket', async () => {
    const { org, ticketOf } = await orderedFor([guest])
    const ticket = ticketOf(guest.email)
    await editAttendee(org.owner, org.code, ticket, lin)
    const token = await tokenOf(org.owner, ticket.id)
    org.mailer.clear()

    await expect(
      editAttendee(org.owner, org.code, ticket, { ...guest, email: guestEmail('other') }),
    ).rejects.toMatchObject({ code: 'REGISTRATION_CONFLICT', defined: true })
    expect(await rowOf(org.owner, ticket.id)).toMatchObject({
      ...{ attendeeName: lin.name, attendeeEmail: lin.email },
      version: 1,
      attendeeEmailChanges: 1,
      checkInToken: token,
    })
    expect(org.mailer.sent).toEqual([])
  })

  it('refuses a sixth email change, but still changes the name', async () => {
    const { org, ticketOf } = await orderedFor([guest])
    const { id } = ticketOf(guest.email)
    for (let version = 0; version < 5; version++) {
      const email = guestEmail(`change-${version}`)
      await editAttendee(org.owner, org.code, { id, version }, { ...guest, email })
    }
    org.mailer.clear()
    const fifth = { ...guest, email: guestEmail('change-4') }

    await expect(editAttendee(org.owner, org.code, { id, version: 5 }, lin)).rejects.toMatchObject({
      code: 'ATTENDEE_EMAIL_LIMIT',
      defined: true,
      message: "This ticket's email can't be changed again. You can still change the name.",
    })
    expect(org.mailer.sent).toEqual([])
    await editAttendee(org.owner, org.code, { id, version: 5 }, { ...fifth, name: lin.name })
    expect(await rowOf(org.owner, id)).toMatchObject({
      attendeeName: lin.name,
      attendeeEmail: fifth.email,
      version: 6,
      attendeeEmailChanges: 5,
    })
  })

  it('names an email that another live ticket for the Event has', async () => {
    const { org, ticketOf } = await orderedFor([guest, lin])
    const ticket = ticketOf(guest.email)

    await editAttendee(org.owner, org.code, ticket, { ...lin, email: lin.email.toUpperCase() })

    expect(await rowOf(org.owner, ticket.id)).toMatchObject({
      personId: null,
      attendeeEmail: lin.email,
    })
    expect(org.mailer.sent).toMatchObject([{ to: [{ email: lin.email }] }])
  })

  describe('naming the Buyer’s own email', () => {
    it('links the ticket to the Buyer and emails their new code once', async () => {
      const { org, ticketOf } = await orderedFor([guest, lin])
      const email = await emailOf(org.owner)
      const owner = await personByEmail(org.owner.getDb(), email)
      const ticket = ticketOf(guest.email)

      await editAttendee(org.owner, org.code, ticket, { name: 'Me', email: email.toUpperCase() })

      expect(await rowOf(org.owner, ticket.id)).toMatchObject({
        personId: owner?.id,
        attendeeEmail: email,
      })
      expect(await tokenOf(org.owner, ticket.id)).not.toBe(ticket.checkInToken)
      expect(org.mailer.sent).toMatchObject([{ to: [{ email }], inlineImages: [{}] }])
      expect((await viewOf(org.owner, org.code)).viewer).toMatchObject({ registered: true })
    })

    it('links it also when the Buyer holds another ticket with that email', async () => {
      const org = await orgWithPublishedEvent()
      const tickets = [{ ticketTypeId: org.ticketTypeId, dates: null, quantity: 2 }]
      await call(event.register, { code: org.code, tickets }, { context: org.owner })
      const unnamed = (await registrationsOf(org.owner, org.id)).find((row) => !row.personId)
      if (!unnamed) throw new Error('No unnamed ticket')
      const email = await emailOf(org.owner)

      await editAttendee(org.owner, org.code, unnamed, { name: 'Me', email })

      // Not through `getTickets`, which would claim it.
      const [first, second] = await registrationsOf(org.owner, org.id)
      expect(first?.personId).toBeTruthy()
      expect(second?.personId).toBe(first?.personId)
    })
  })

  it.each([
    'another Person',
    'its Attendee',
    'the Org’s owner',
    'an admin',
  ] as const)('lets only the Buyer edit, not %s', async (caller) => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const buyer = await signedInPerson('Buyer')
    const attendee = await signedInPerson('Attendee')
    const email = await emailOf(attendee)
    const tickets = [
      {
        ticketTypeId: org.ticketTypeId,
        dates: null,
        quantity: 1,
        attendees: [{ name: 'Attendee', email }],
      },
    ]
    await call(event.register, { code: org.code, tickets }, { context: buyer })
    const [ticket] = await registrationsOf(buyer, org.id)
    if (!ticket) throw new Error('No ticket')
    const context = {
      'another Person': () => signedInPerson('Stranger'),
      'its Attendee': async () => attendee,
      'the Org’s owner': async () => org.owner,
      'an admin': () => signedInMember(org.orgId, 'admin'),
    }[caller]

    await expect(editAttendee(await context(), org.code, ticket, lin)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
    expect(await rowOf(buyer, ticket.id)).toMatchObject({ version: 0, attendeeEmail: email })
  })
})

describe('claiming tickets on the tickets page', () => {
  it('claims a ticket named since sign-in, emails its new code once and locks it for the Buyer', async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const services = createTestAuth()
    const grace = newSignUp('Grace')
    const headers = await signUpVerifiedAndSignIn(services.auth, services.mailer, grace)
    const attendee = testContext(services, headers)
    await orderNamedTickets(org, [grace])
    const [before] = await registrationsOf(org.owner, org.id)
    services.mailer.clear()

    for (let visit = 0; visit < 2; visit++) {
      expect((await ticketsOf(attendee, org.code)).tickets).toMatchObject([{ own: true }])
    }

    const [after] = await registrationsOf(org.owner, org.id)
    expect(after?.checkInToken).not.toBe(before?.checkInToken)
    expect(services.mailer.sent).toMatchObject([{ to: [{ email: grace.email }] }])
    expect((await ticketsOf(org.owner, org.code)).tickets).toMatchObject([
      { claimed: true, edit: null },
    ])
  })

  it("leaves another address's ticket, and their own while their email is unverified", async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const attendee = await signedInPerson('Grace')
    const email = await emailOf(attendee)
    await orderNamedTickets(org, [{ name: 'Grace', email }])

    expect((await ticketsOf(await signedInPerson('Lin'), org.code)).tickets).toEqual([])
    await attendee
      .getDb()
      .update(schema.person)
      .set({ emailVerified: false })
      .where(eq(schema.person.email, email))
    expect(
      (await call(event.listPersonal, { section: 'upcoming' }, { context: attendee })).items,
    ).toEqual([])
    expect((await ticketsOf(attendee, org.code)).tickets).toEqual([])
    expect(await registrationsOf(org.owner, org.id)).toMatchObject([{ personId: null }])
  })
})

describe('claiming tickets at sign-in', () => {
  it('does not claim for an unverified session', async () => {
    const { auth, db } = createTestAuth()
    const input = newSignUp()
    const org = await orgWithPublishedEvent({ namedTickets: true })
    await orderNamedTickets(org, [{ name: input.name, email: input.email }])

    const { internalAdapter } = await auth.$context
    const user = await internalAdapter.createUser(
      { name: input.name, email: input.email, emailVerified: false },
      { method: 'email-otp' },
    )
    await internalAdapter.createSession(user.id)
    expect(await registrationsOf(org.owner, org.id)).toMatchObject([{ personId: null }])
    expect((await personByEmail(db, input.email))?.emailVerified).toBe(false)
  })

  it('claims every unchecked ticket that names the Person, also when they hold one, and emails each new code', async () => {
    const services = createTestAuth()
    const input = newSignUp('Grace')
    const headers = await signUpVerifiedAndSignIn(services.auth, services.mailer, input)
    const grace = testContext(services, headers)
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const other = await signedInPerson('Other Buyer')
    await orderNamedTickets(org, [input])
    await ticketsOf(grace, org.code)
    await orderNamedTickets({ ...org, owner: other }, [input, input, input])
    const before = await registrationsOf(org.owner, org.id)
    const waiting = before.filter((row) => !row.personId)
    const [admitted, ...unchecked] = waiting
    if (!admitted) throw new Error('No waiting ticket')
    await markCheckedIn(org.owner, admitted.id)
    services.mailer.clear()

    await services.auth.api.signInEmail({ body: input })

    const after = await registrationsOf(org.owner, org.id)
    expect(after.filter((row) => !row.personId).map((row) => row.id)).toEqual([admitted.id])
    for (const { id, checkInToken } of before) {
      const kept = !unchecked.some((ticket) => ticket.id === id)
      expect(after.find((row) => row.id === id)?.checkInToken === checkInToken).toBe(kept)
    }
    const codes = services.mailer.sent.map((message) => message.inlineImages?.[0]?.content)
    expect(codes).toHaveLength(2)
    expect(codes[0]).not.toEqual(codes[1])
  })

  it('shows a claimed active ticket even when its Attendee has a pending Order for someone else', async () => {
    const org = await orgWithPaidTicketType({ namedTickets: true })
    const services = createTestAuth()
    const input = newSignUp()
    const headers = await signUpVerifiedAndSignIn(services.auth, services.mailer, input)
    const attendee = testContext(services, headers)
    await buy(attendee, org, {
      tickets: [
        {
          ticketTypeId: org.paidTicketTypeId,
          dates: null,
          quantity: 1,
          attendees: [{ name: 'Guest', email: guestEmail('guest') }],
        },
      ],
    })
    await orderNamedTickets(org, [{ name: input.name, email: input.email }])

    await services.auth.api.signInEmail({ body: input })
    expect((await viewOf(attendee, org.code)).viewer).toMatchObject({ registered: true })
  })

  it('claims a ticket bought while its Attendee was signed in when they open the Event page', async () => {
    const services = createTestAuth()
    const input = newSignUp('Grace')
    const headers = await signUpVerifiedAndSignIn(services.auth, services.mailer, input)
    const grace = testContext(services, headers)
    const org = await orgWithPublishedEvent({ namedTickets: true })
    await orderNamedTickets(org, [input])
    services.mailer.sent.length = 0

    for (const _visit of ['first', 'second']) {
      expect((await viewOf(grace, org.code)).viewer).toMatchObject({
        registered: true,
        hasTickets: true,
      })
    }
    expect(services.mailer.sent).toMatchObject([{ to: [{ email: input.email }] }])
  })

  it('emails each newly claimed active ticket once through verified sign-in', async () => {
    const { auth, mailer } = createTestAuth()
    const input = newSignUp('Grace')
    await signUpVerifiedAndSignIn(auth, mailer, input)
    const first = await orgWithPublishedEvent({ namedTickets: true })
    const second = await orgWithPublishedEvent({ namedTickets: true })
    const ended = await orgWithPublishedEvent({ namedTickets: true })
    for (const org of [first, second, ended]) await orderNamedTickets(org, [input])
    await moveEvent(ended.owner, ended.id, past)
    mailer.clear()

    for (let i = 0; i < 2; i++) {
      const response = await authPost(auth, '/sign-in/email', input)
      expect(response.status).toBe(200)
      expect(mailer.sent).toHaveLength(2)
      for (const org of [first, second]) {
        const message = mailer.sent.find((mail) => mail.text?.includes(org.eventSlug))
        expect(message?.to).toEqual([{ email: input.email }])
        expect(message?.inlineImages).toHaveLength(1)
      }
    }
  })

  it('keeps sign-in successful when replacement delivery fails', async () => {
    const { auth, mailer } = createTestAuth()
    const input = newSignUp('Grace')
    await signUpVerifiedAndSignIn(auth, mailer, input)
    const org = await orgWithPublishedEvent({ namedTickets: true })
    await orderNamedTickets(org, [input])
    mailer.failFor(input.email)
    using log = vi.spyOn(console, 'error').mockImplementation(() => {})

    const response = await authPost(auth, '/sign-in/email', input)

    expect(response.status).toBe(200)
    const [ticket] = await registrationsOf(org.owner, org.id)
    expect(log).toHaveBeenCalledWith(expect.stringContaining('failed'), [
      { id: ticket?.id, cause: 'rejected', status: 422 },
    ])
  })

  it('claims active and pending tickets across Orgs, skipping cancelled and other addresses', async () => {
    const services = createTestAuth()
    const input = newSignUp('Grace')
    const named = { name: 'Grace on badge', email: input.email.toUpperCase() }
    const active = await orgWithPublishedEvent({ namedTickets: true })
    const pending = await orgWithPaidTicketType({ namedTickets: true })
    const cancelled = await orgWithPublishedEvent({ namedTickets: true })
    await orderNamedTickets(active, [named, { name: 'Other', email: guestEmail('other') }])
    await orderNamedTickets(pending, [named], pending.paidTicketTypeId)
    await orderNamedTickets(cancelled, [named])
    await cancelEvent(cancelled.owner, cancelled, cancelled.current.version)

    const headers = await signUpVerifiedAndSignIn(services.auth, services.mailer, input)
    expect(services.mailer.sent.filter((message) => message.inlineImages)).toHaveLength(1)
    const attendee = testContext(services, headers)
    const person = await personByEmail(services.db, input.email)
    const claimed = { personId: person?.id, attendeeEmail: input.email, attendeeName: named.name }
    expect(await registrationsOf(active.owner, active.id)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ...claimed, status: 'active' }),
        expect.objectContaining({ personId: null, attendeeName: 'Other' }),
      ]),
    )
    expect(await registrationsOf(pending.owner, pending.id)).toMatchObject([
      { ...claimed, status: 'pending' },
    ])
    expect(await registrationsOf(cancelled.owner, cancelled.id)).toMatchObject([
      { personId: null, status: 'cancelled' },
    ])
    const upcoming = await call(event.listPersonal, { section: 'upcoming' }, { context: attendee })
    expect(upcoming.items).toContainEqual(
      expect.objectContaining({ shortCode: active.code, status: 'attending' }),
    )
    const viewer = await ticketsOf(attendee, active.code)
    expect(viewer).toMatchObject({
      tickets: [{ own: true, attendeeName: named.name, orderId: null }],
    })
    const buyer = await ticketsOf(active.owner, active.code)
    expect(buyer.tickets).toHaveLength(2)
    expect(buyer.tickets).toContainEqual(
      expect.objectContaining({
        id: viewer.tickets[0]?.id,
        own: false,
        attendeeName: named.name,
      }),
    )
    await cancelOwnTicket(attendee, active.code)
    expect((await ticketsOf(active.owner, active.code)).tickets).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ attendeeName: 'Other', cancelled: false }),
        expect.objectContaining({ attendeeName: named.name, cancelled: true }),
      ]),
    )
  })

  it('skips a checked-in ticket without blocking sign-in or other Events, and claims it once the mark is cleared', async () => {
    const services = createTestAuth()
    const input = newSignUp('Grace')
    const marked = await orgWithPublishedEvent({ namedTickets: true })
    const other = await orgWithPublishedEvent({ namedTickets: true })
    for (const org of [marked, other]) await orderNamedTickets(org, [input])
    const [ordered] = await registrationsOf(marked.owner, marked.id)
    if (!ordered) throw new Error('No ticket')
    await markCheckedIn(marked.owner, ordered.id)
    const [ticket] = await registrationsOf(marked.owner, marked.id)
    const [otherTicket] = await registrationsOf(other.owner, other.id)
    if (!ticket || !otherTicket) throw new Error('No tickets')

    const headers = await signUpVerifiedAndSignIn(services.auth, services.mailer, input)

    expect(await services.auth.api.getSession({ headers })).toBeTruthy()
    const person = await personByEmail(services.db, input.email)
    expect(services.mailer.sent.filter((message) => message.inlineImages)).toHaveLength(1)
    expect(await registrationsOf(marked.owner, marked.id)).toEqual([ticket])
    const [claimedOther] = await registrationsOf(other.owner, other.id)
    expect(claimedOther).toMatchObject({ personId: person?.id })
    expect(claimedOther?.checkInToken).not.toBe(otherTicket.checkInToken)

    await markCheckedIn(marked.owner, ticket.id, null)
    await services.auth.api.signInEmail({ body: input })
    const [claimed] = await registrationsOf(marked.owner, marked.id)
    expect(claimed).toMatchObject({ personId: person?.id, checkedInAt: null })
    expect(claimed?.checkInToken).not.toBe(ticket.checkInToken)

    await services.auth.api.signInEmail({ body: input })
    expect(await registrationsOf(marked.owner, marked.id)).toEqual([claimed])
    expect(await registrationsOf(other.owner, other.id)).toEqual([claimedOther])
  })
})

describe('a checked-in ticket', () => {
  /**
   * Ada's Order of named tickets: her own, Grace's, which Grace claimed, and Lin's, unclaimed,
   * on an Org with an admin. Each context sends with its own mailer.
   */
  async function adasOrder() {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const { buyer, attendee } = await orderForOthers(org)
    const admin = await signedInMember(org.orgId, 'admin')
    const rows = await registrationsOf(org.owner, org.id)
    const ticketOf = (name: string) => {
      const found = rows.find((row) => row.attendeeName === name)
      if (!found) throw new Error(`No ticket for ${name}`)
      return found
    }
    const withMailer = (context: ORPCContext) => ({ ...context, mailer: new InMemoryMailer() })
    const callers = {
      buyer: withMailer(buyer),
      attendee: withMailer(attendee),
      owner: withMailer(org.owner),
      admin: withMailer(admin),
    }
    return {
      org,
      ...callers,
      ada: ticketOf('Ada'),
      grace: ticketOf('Grace'),
      lin: ticketOf('Lin'),
      sent: () => Object.values(callers).flatMap(({ mailer }) => mailer.sent),
    }
  }

  async function list(context: ORPCContext, section: 'upcoming' | 'collection' | 'otherPast') {
    return (await call(event.listPersonal, { section }, { context })).items
  }

  it('gives Event cancellation precedence over Check-ins for Buyer and holder', async () => {
    const { org, buyer, attendee, grace } = await adasOrder()
    await markCheckedIn(org.owner, grace.id)
    await cancelEvent(org.owner, org, org.current.version)
    for (const context of [buyer, attendee]) {
      expect(await list(context, 'upcoming')).toMatchObject([{ status: 'cancelled' }])
    }
    expect((await ticketsOf(attendee, org.code)).tickets).toMatchObject([
      { id: grace.id, cancelled: true },
    ])
    expect((await ticketsOf(buyer, org.code)).tickets).toHaveLength(3)
    await moveEvent(org.owner, org.id, past)
    for (const context of [buyer, attendee]) {
      expect(await list(context, 'upcoming')).toEqual([])
      expect(await list(context, 'collection')).toEqual([])
      expect(await list(context, 'otherPast')).toMatchObject([{ status: 'cancelled' }])
    }
  })

  type Arranged = Awaited<ReturnType<typeof adasOrder>>

  function editAttendee(
    context: ORPCContext,
    code: string,
    ticket: { id: string; version: number },
  ) {
    const attendee = { name: 'Max', email: guestEmail('max') }
    const { id: registrationId, version } = ticket
    const input = { code, registrationId, version, attendee, answers: [] }
    return call(event.editTicket, input, { context })
  }

  function cancelAsOrganizer(context: ORPCContext, org: PublishedOrg, registrationId: string) {
    const input = { orgSlug: org.slug, code: org.code, registrationId }
    return call(event.cancelAttendeeRegistration, input, { context })
  }

  const actions = {
    'the Buyer edits': (a: Arranged) => editAttendee(a.buyer, a.org.code, a.lin),
    'the Buyer cancels': (a: Arranged) => cancelTicket(a.buyer, a.org.code, a.lin.id),
    'its claimed Attendee cancels': (a: Arranged) =>
      cancelTicket(a.attendee, a.org.code, a.grace.id),
    'the owner cancels': (a: Arranged) => cancelAsOrganizer(a.owner, a.org, a.lin.id),
    'an admin cancels': (a: Arranged) => cancelAsOrganizer(a.admin, a.org, a.lin.id),
  }

  it.each(
    Object.keys(actions) as (keyof typeof actions)[],
  )('is refused when %s it, changing nothing and emailing nobody', async (action) => {
    const arranged = await adasOrder()
    const { org } = arranged
    const target = action === 'its claimed Attendee cancels' ? arranged.grace : arranged.lin
    await markCheckedIn(org.owner, target.id)
    const before = await registrationsOf(org.owner, org.id)
    const count = await registeredCountOf(org.owner, org.id)
    const refusal = {
      code: 'TICKET_CHECKED_IN',
      defined: true,
      message: "This ticket has been checked in, so it can't be changed or cancelled.",
    }

    await expect(actions[action](arranged)).rejects.toMatchObject(refusal)
    await moveEvent(org.owner, org.id, running)
    await expect(actions[action](arranged)).rejects.toMatchObject(refusal)

    expect(await registrationsOf(org.owner, org.id)).toEqual(before)
    expect(await registeredCountOf(org.owner, org.id)).toBe(count)
    expect(arranged.sent()).toEqual([])
  })

  it.each(
    Object.keys(actions) as (keyof typeof actions)[],
  )('is still open while the Event is running when %s one not checked in', async (action) => {
    const arranged = await adasOrder()
    const { org } = arranged
    const target = action === 'its claimed Attendee cancels' ? arranged.grace : arranged.lin
    await moveEvent(org.owner, org.id, running)

    await actions[action](arranged)

    const row = (await registrationsOf(org.owner, org.id)).find(({ id }) => id === target.id)
    expect(row).toMatchObject(
      action === 'the Buyer edits' ? { attendeeEmail: guestEmail('max') } : { status: 'cancelled' },
    )
  })

  it('leaves the Order’s other tickets to the usual rules', async () => {
    const { org, buyer, owner, ada, grace, lin } = await adasOrder()
    await markCheckedIn(org.owner, grace.id)

    expect(await editAttendee(buyer, org.code, lin)).toEqual({ version: 1 })
    await cancelTicket(buyer, org.code, lin.id)
    await cancelAsOrganizer(owner, org, ada.id)

    const rows = await registrationsOf(org.owner, org.id)
    expect(Object.fromEntries(rows.map((row) => [row.id, row.status]))).toEqual({
      [ada.id]: 'cancelled',
      [grace.id]: 'active',
      [lin.id]: 'cancelled',
    })
    expect(buyer.mailer.sent.map((message) => message.to)).toEqual([
      [{ email: guestEmail('max') }],
      [{ email: guestEmail('max') }],
    ])
    expect(owner.mailer.sent.map((message) => message.to)).toEqual([[{ email: ada.attendeeEmail }]])
  })

  it('shows the Buyer, its Attendee and the organizers it is checked in, without its code', async () => {
    const { org, buyer, attendee, grace, lin } = await adasOrder()
    await markCheckedIn(org.owner, grace.id)
    await markCheckedIn(org.owner, lin.id)

    const bought = (await ticketsOf(buyer, org.code)).tickets
    const held = (await ticketsOf(attendee, org.code)).tickets
    const listed = await call(
      event.listRegistrations,
      { orgSlug: org.slug, code: org.code },
      { context: org.owner },
    )

    expect(bought).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ attendeeName: 'Ada', checkedIn: false }),
        expect.objectContaining({ attendeeName: 'Grace', checkedIn: true, edit: null }),
        expect.objectContaining({ attendeeName: 'Lin', checkedIn: true, edit: null }),
      ]),
    )
    expect(held).toMatchObject([{ own: true, checkedIn: true }])
    expect(listed.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Ada', checkedInAt: null }),
        expect.objectContaining({ name: 'Grace', checkedInAt: expect.any(Date) }),
      ]),
    )
    const rows = await registrationsOf(org.owner, org.id)
    for (const response of [bought, held, listed]) {
      for (const row of rows) expect(JSON.stringify(response)).not.toContain(row.checkInToken)
    }
  })
})

describe('event.register', () => {
  it('registers a signed-in Person on the Event’s Ticket Type, and the page shows it', async () => {
    const org = await orgWithPublishedEvent()
    const attendee = await signedInPerson('Attendee')

    await call(profile.update, { name: 'Ada King' }, { context: attendee })
    const email = await emailOf(attendee)
    await attendee
      .getDb()
      .update(schema.person)
      .set({ email: email.toUpperCase() })
      .where(eq(schema.person.email, email))

    await register(attendee, org.code)

    const [ticket] = await attendee
      .getDb()
      .select()
      .from(schema.ticketType)
      .where(eq(schema.ticketType.eventId, org.id))
    const session = await attendee.getAuth().api.getSession({ headers: attendee.headers })
    expect(await registrationsOf(attendee, org.id)).toEqual([
      expect.objectContaining({
        organizationId: org.orgId,
        ticketTypeId: ticket?.id,
        personId: session?.user.id,
        attendeeName: 'Ada King',
        attendeeEmail: email,
        status: 'active',
      }),
    ])
    expect(ticket?.registeredCount).toBe(1)
    expect((await viewOf(attendee, org.code)).viewer).toEqual({
      member: false,
      hasTickets: true,
      registered: true,
      buysAgain: true,
      paymentPending: false,
      canResumeCheckout: false,
      cancelled: false,
      paid: false,
      joinLink: null,
    })
  })

  it('registers a Member of the host Org', async () => {
    const org = await orgWithPublishedEvent()

    await register(org.owner, org.code)

    expect((await viewOf(org.owner, org.code)).viewer).toMatchObject({ registered: true })
  })

  it('answers NOT_FOUND to registering for or cancelling on a Draft Event, writing nothing', async () => {
    const org = await orgWithPublishedEvent({}, { draft: true })
    const attendee = await signedInPerson('Attendee')

    await expect(register(attendee, org.code)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(cancelTicket(attendee, org.code, randomUUID())).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
    expect(await registeredCountOf(org.owner, org.id)).toBe(0)
    expect(await registrationsOf(org.owner, org.id)).toEqual([])
  })

  it.each([
    [
      'an Event that has ended',
      'REGISTRATION_CLOSED',
      async () => {
        const org = await orgWithPublishedEvent()
        await moveEvent(org.owner, org.id, past)
        return org
      },
    ],
    [
      'a Cancelled Event',
      'REGISTRATION_CLOSED',
      async () => {
        const org = await orgWithPublishedEvent()
        await cancelEvent(org.owner, org, org.current.version)
        return org
      },
    ],
    [
      'a full Event',
      'SOLD_OUT',
      async () => {
        const org = await orgWithPublishedEvent({ capacity: 1 })
        await register(await signedInPerson('First'), org.code)
        return org
      },
    ],
  ] as const)('refuses %s with %s, writing nothing', async (_, code, arrange) => {
    const org = await arrange()
    const attendee = await signedInPerson('Attendee')
    const before = await registeredCountOf(org.owner, org.id)

    await expect(register(attendee, org.code)).rejects.toMatchObject({
      code,
      status: 409,
      defined: true,
    })
    expect(await registeredCountOf(org.owner, org.id)).toBe(before)
    expect(await registrationsOf(org.owner, org.id)).toHaveLength(before ?? 0)
  })

  it.each([
    [null],
    [1],
  ])('refuses a second registration with ALREADY_REGISTERED (capacity %s)', async (capacity) => {
    const org = await orgWithPublishedEvent({ capacity })
    const attendee = await signedInPerson('Attendee')
    await register(attendee, org.code)

    await expect(register(attendee, org.code)).rejects.toMatchObject({
      code: 'ALREADY_REGISTERED',
    })
    expect(await registeredCountOf(org.owner, org.id)).toBe(1)
  })

  it('sells a first Order to someone an unclaimed ticket names, and refuses it once they claimed that one', async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const context = await signedInPerson('Grace')
    const grace = { name: 'Grace', email: await emailOf(context) }
    await orderNamedTickets(org, [grace])

    await orderNamedTickets({ ...org, owner: context }, [grace])
    expect(await registeredCountOf(org.owner, org.id)).toBe(2)

    const lin = await signedInPerson('Lin')
    const attendee = { name: 'Lin', email: await emailOf(lin) }
    const other = await signedInPerson('Other Buyer')
    await orderNamedTickets({ ...org, owner: other }, [attendee])
    await ticketsOf(lin, org.code)
    await expect(
      orderNamedTickets({ ...org, owner: lin }, [guestNamed('Guest')]),
    ).rejects.toMatchObject({ code: 'ALREADY_REGISTERED', defined: true })
  })

  it('refuses a first Order sent twice when all its tickets are for guests, also once they claimed them', async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const buyer = await signedInPerson('Buyer')
    const guest = await signedInPerson('Grace')
    const attendees = [{ name: 'Grace', email: await emailOf(guest) }]
    const order = (repeat = false) =>
      call(
        event.register,
        {
          code: org.code,
          repeat,
          tickets: [{ ticketTypeId: org.ticketTypeId, dates: null, quantity: 1, attendees }],
        },
        { context: buyer },
      )
    await order()

    await expect(order()).rejects.toMatchObject({ code: 'ALREADY_REGISTERED' })
    await ticketsOf(guest, org.code)
    await expect(order()).rejects.toMatchObject({ code: 'ALREADY_REGISTERED' })
    expect((await viewOf(buyer, org.code)).viewer).toMatchObject({
      registered: false,
      buysAgain: true,
    })
    await order(true)
    expect(await registeredCountOf(org.owner, org.id)).toBe(2)
  })

  it('takes the place on the Ticket Type it names, keeping its VAT rate in an Order in the Event’s currency', async () => {
    const org = await orgWithPublishedEvent({ currency: 'GBP' })
    const vip = await addFreeTicketType(org, 10)

    await register(await signedInPerson('Attendee'), org.code, vip.id)

    expect(
      (await ticketTypesOf(org.owner, org.id)).map(({ name, registeredCount }) => ({
        name,
        registeredCount,
      })),
    ).toEqual([
      { name: 'General admission', registeredCount: 0 },
      { name: 'VIP', registeredCount: 1 },
    ])
    const [registration] = await registrationsOf(org.owner, org.id)
    expect(registration).toMatchObject({
      ticketTypeId: vip.id,
      priceCents: 0,
      vatRateBp: 2000,
      vatAmountCents: 0,
    })
    const orders = await org.owner
      .getDb()
      .select()
      .from(schema.order)
      .where(eq(schema.order.eventId, org.id))
    expect(orders).toMatchObject([{ totalCents: 0, currency: 'GBP', status: 'completed' }])
  })

  it('shows anyone a paid Ticket Type with its price', async () => {
    const org = await orgWithPaidTicketType()

    expect(
      await call(event.getPublished, { code: org.code }, { context: signedOut() }),
    ).toMatchObject({
      event: {
        currency: 'EUR',
        ticketTypes: [
          { name: 'General admission', priceCents: 0, sales: { state: 'on_sale' } },
          {
            id: org.paidTicketTypeId,
            name: 'VIP',
            priceCents: 12100,
            sales: { state: 'on_sale' },
            maxQuantity: 10,
          },
        ],
      },
    })
  })

  it("answers NOT_FOUND to another Event's Ticket Type, writing nothing", async () => {
    const org = await orgWithPublishedEvent()
    const other = await orgWithPublishedEvent()

    await expect(
      register(await signedInPerson('Attendee'), org.code, other.ticketTypeId),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await registeredCountOf(other.owner, other.id)).toBe(0)
    expect(await registrationsOf(org.owner, org.id)).toEqual([])
  })

  it('gives the last place to exactly one of two Persons registering at once', async () => {
    const org = await orgWithPublishedEvent({ capacity: 1 })
    const [ada, bob] = await Promise.all([signedInPerson('Ada'), signedInPerson('Bob')])

    const results = await Promise.allSettled([
      register(ada, org.code),
      register(onOwnConnection(bob), org.code),
    ])

    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({
      reason: { code: 'SOLD_OUT' },
    })
    expect(await registeredCountOf(org.owner, org.id)).toBe(1)
    expect(await registrationsOf(org.owner, org.id)).toHaveLength(1)
  })

  it('counts a Person registering twice at once only once', async () => {
    const org = await orgWithPublishedEvent()
    const attendee = await signedInPerson('Attendee')

    const results = await Promise.allSettled([
      register(attendee, org.code),
      register(onOwnConnection(attendee), org.code),
    ])

    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(await registeredCountOf(org.owner, org.id)).toBe(1)
  })

  it.each([
    ['an unknown code', 'abcdefgh', 'NOT_FOUND', signedInPerson],
    ['a signed-out visitor', null, 'UNAUTHORIZED', signedOut],
  ] as const)('refuses %s with %s', async (_, code, refusal, caller) => {
    const org = await orgWithPublishedEvent()

    await expect(
      register(await caller('Attendee'), code ?? org.code, org.ticketTypeId),
    ).rejects.toMatchObject({
      code: refusal,
    })
  })

  describe('the confirmation email', () => {
    afterEach(() => {
      vi.restoreAllMocks()
    })

    it('sends one confirmation to the Buyer listing only the tickets in this Order', async () => {
      const org = await orgWithPublishedEvent()
      const vip = await addFreeTicketType(org)
      const buyer = { ...(await signedInPerson('Ada')), mailer: new InMemoryMailer() }
      const tickets = [
        { ticketTypeId: org.ticketTypeId, dates: null, quantity: 3 },
        { ticketTypeId: vip.id, dates: null, quantity: 2 },
      ]
      await call(event.register, { code: org.code, tickets }, { context: buyer })
      expect(buyer.mailer.sent).toHaveLength(1)
      const [sent] = sentTo(buyer.mailer, await emailOf(buyer))
      expect(sent?.inlineImages).toHaveLength(1)
      expect(sent?.text).toContain('2 General admission tickets')
      expect(sent?.text).toContain('2 VIP tickets')
      await call(
        event.register,
        {
          code: org.code,
          repeat: true,
          tickets: [{ ticketTypeId: vip.id, dates: null, quantity: 1 }],
        },
        { context: buyer },
      )
      expect(buyer.mailer.sent).toHaveLength(2)
      const again = buyer.mailer.sent[1]
      expect(again?.inlineImages).toHaveLength(1)
      expect(again?.text).toContain('VIP')
      expect(again?.text).toContain('Unnamed')
      expect(again?.text).not.toContain('General admission')
      expect(again?.text).not.toContain('Cancel on your tickets page')
    })

    it('goes to the attendee with an .ics file and, for an online Event, the join link', async () => {
      const org = await orgWithPublishedEvent({ location: { kind: 'online', url: joinLink } })
      const mailer = new InMemoryMailer()
      const attendee = { ...(await signedInPerson('Attendee')), mailer }
      const email = await emailOf(attendee)

      await register(attendee, org.code)

      expect(mailer.sent).toHaveLength(1)
      const [sent] = sentTo(mailer, email)
      expect(sent?.subject).toBe("You're going to Tech Summit")
      expect(sent?.text).toContain(joinLink)
      expect(sent?.html).toContain(joinLink)
      expect(sent?.text).toContain(`http://localhost:3000/my-tickets?event=${org.eventSlug}`)
      expect(sent?.text).toContain('help@acme.example')
      expect(sent?.html).toContain('mailto:help@acme.example')
      expect(spaced(sent?.text)).toContain('or cancel it on your tickets page')
      expect(sent?.html).toMatch(new RegExp(`<a href="${joinLink}"(?:(?!</a>)[^])*Join online`))
      expect(sent?.replyTo).toEqual({ email: 'help@acme.example' })
      expect(sent?.attachments).toEqual([
        {
          filename: `${org.eventSlug}.ics`,
          contentType: 'text/calendar',
          content: expect.any(String),
        },
      ])
      const ics = String(sent?.attachments?.[0]?.content).replaceAll('\r\n ', '')
      expect(ics).toContain('SUMMARY:Tech Summit')
      expect(ics).toContain('DTSTART:20990520T060000Z')
      expect(ics).toContain(`SEQUENCE:${org.current.version}`)
      expect(ics).toContain(`LOCATION:${joinLink}`)
      expect(ics).toContain(`URL:http://localhost:3000/my-tickets?event=${org.eventSlug}`)
    })

    it('gives an in-person Event’s venue and no join link', async () => {
      const org = await orgWithPublishedEvent()
      const mailer = new InMemoryMailer()
      const attendee = { ...(await signedInPerson('Attendee')), mailer }

      await register(attendee, org.code)

      const ics = String(mailer.sent[0]?.attachments?.[0]?.content).replaceAll('\r\n ', '')
      expect(mailer.sent[0]?.text).toContain('Megaron')
      expect(ics).toContain('LOCATION:Megaron\\, Vasilissis Sofias\\, Athens')
    })

    it('keeps the Registration and logs when the email fails', async () => {
      const org = await orgWithPublishedEvent()
      const mailer = new InMemoryMailer()
      const attendee = { ...(await signedInPerson('Attendee')), mailer }
      mailer.failFor(await emailOf(attendee))
      const send = vi.spyOn(mailer, 'send')
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})

      await register(attendee, org.code)

      const seats = await registrationsOf(org.owner, org.id)
      expect(seats).toMatchObject([{ status: 'active' }])
      expect(log).toHaveBeenCalledWith(expect.stringContaining(org.code), [
        { id: seats[0]?.personId, cause: 'rejected', status: 422 },
      ])
      expect(send).toHaveBeenCalledOnce()
    })

    it('is not sent when registering is refused or a Registration is cancelled', async () => {
      const org = await orgWithPublishedEvent()
      const mailer = new InMemoryMailer()
      const attendee = { ...(await signedInPerson('Attendee')), mailer }
      await register(attendee, org.code)
      mailer.clear()

      await expect(register(attendee, org.code)).rejects.toThrow()
      await cancelOwnTicket(attendee, org.code)

      expect(mailer.sent).toEqual([])
    })
  })
})

describe('event.cancelRegistration', () => {
  it('cancels as the attendee, frees the place and lets the Person register again on a new row', async () => {
    const org = await orgWithPublishedEvent({ capacity: 1 })
    const mailer = new InMemoryMailer()
    const attendee = { ...(await signedInPerson('Attendee')), mailer }
    await register(attendee, org.code)
    const [first] = await registrationsOf(org.owner, org.id)

    await cancelOwnTicket(attendee, org.code)

    expect(await registrationsOf(org.owner, org.id)).toEqual([
      expect.objectContaining({
        status: 'cancelled',
        cancelledAt: expect.any(Date),
        cancelledBy: first?.personId,
      }),
    ])
    expect(await registeredCountOf(org.owner, org.id)).toBe(0)
    expect((await viewOf(attendee, org.code)).viewer).toMatchObject({ registered: false })
    expect(mailer.sent.map((sent) => sent.subject)).toEqual(["You're going to Tech Summit"])

    await register(attendee, org.code)

    const rows = await registrationsOf(org.owner, org.id)
    expect(rows).toHaveLength(2)
    expect(rows).toContainEqual(expect.objectContaining({ id: first?.id, status: 'cancelled' }))
    expect(rows).toContainEqual(
      expect.objectContaining({ status: 'active', cancelledAt: null, cancelledBy: null }),
    )
    expect(await registeredCountOf(org.owner, org.id)).toBe(1)
  })

  it('lets someone else take a cancelled place', async () => {
    const org = await orgWithPublishedEvent({ capacity: 1 })
    const first = await signedInPerson('First')
    await register(first, org.code)
    await cancelOwnTicket(first, org.code)

    await register(await signedInPerson('Second'), org.code)

    expect(await registeredCountOf(org.owner, org.id)).toBe(1)
  })

  it('refuses once the Event has ended with REGISTRATION_CLOSED', async () => {
    const org = await orgWithPublishedEvent()
    const attendee = await signedInPerson('Attendee')
    await register(attendee, org.code)
    await moveEvent(org.owner, org.id, past)

    await expect(cancelOwnTicket(attendee, org.code)).rejects.toMatchObject({
      code: 'REGISTRATION_CLOSED',
      defined: true,
    })
    expect(await registrationsOf(org.owner, org.id)).toMatchObject([{ status: 'active' }])
    expect(await registeredCountOf(org.owner, org.id)).toBe(1)
  })

  it('refuses a ticket the Person already cancelled with REGISTRATION_NOT_ACTIVE, freeing no place', async () => {
    const org = await orgWithPublishedEvent()
    const attendee = await signedInPerson('Attendee')
    await register(attendee, org.code)
    const [ticket] = await registrationsOf(org.owner, org.id)
    await cancelOwnTicket(attendee, org.code)
    await register(await signedInPerson('Other'), org.code)

    await expect(cancelTicket(attendee, org.code, ticket?.id ?? '')).rejects.toMatchObject({
      code: 'REGISTRATION_NOT_ACTIVE',
      defined: true,
    })
    expect(await registeredCountOf(org.owner, org.id)).toBe(1)
  })

  it("answers NOT_FOUND to someone else's ticket or one the Event doesn't have", async () => {
    const org = await orgWithPublishedEvent()
    await register(await signedInPerson('Attendee'), org.code)
    const [ticket] = await registrationsOf(org.owner, org.id)

    for (const id of [ticket?.id ?? '', randomUUID()]) {
      await expect(cancelTicket(org.owner, org.code, id)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      })
    }
    expect(await registeredCountOf(org.owner, org.id)).toBe(1)
  })

  it('answers a Person cancelling and registering again at once without failing', async () => {
    const org = await orgWithPublishedEvent()
    const attendee = await signedInPerson('Attendee')
    const outcomes = []
    for (let round = 0; round < 10; round++) {
      await register(attendee, org.code).catch(() => {})

      const results = await Promise.allSettled([
        cancelOwnTicket(attendee, org.code),
        register(onOwnConnection(attendee), org.code),
      ])

      const active = (await registrationsOf(org.owner, org.id)).filter(
        (registration) => registration.status === 'active',
      )
      outcomes.push({
        undefinedErrors: results.filter(
          (result) => result.status === 'rejected' && !result.reason.defined,
        ).length,
        registered: await registeredCountOf(org.owner, org.id),
        active: active.length,
      })
    }

    expect(outcomes).toEqual(
      outcomes.map(({ active }) => ({ undefinedErrors: 0, registered: active, active })),
    )
  })
})

describe('cancelling one ticket of an Order', () => {
  type Other = 'unnamed' | 'named' | 'claimed'

  /**
   * Bea's Order of two tickets for the Event, her own and an `other` one: unnamed, named for
   * Grace, or named for Cara, who claimed it. `price` sets both tickets' price; the mail the
   * arrangement sent is cleared.
   */
  async function beasOrder(other: Other, { paid = false } = {}) {
    const org = await orgWithPaidTicketType({ namedTickets: other !== 'unnamed' })
    const bea = { ...(await signedInPerson('Bea')), mailer: new InMemoryMailer() }
    const guest = newSignUp(other === 'claimed' ? 'Cara' : 'Grace')
    const attendees =
      other === 'unnamed'
        ? undefined
        : [
            { name: 'Bea', email: await emailOf(bea) },
            { name: guest.name, email: guest.email },
          ]
    const ticketTypeId = paid ? org.paidTicketTypeId : org.ticketTypeId
    const tickets = [{ ticketTypeId, dates: null, quantity: 2, attendees }]
    if (paid) {
      const { checkoutId } = await buy(bea, org, { tickets })
      await deliverStripeWebhook(checkoutCompleted(org.accountId, checkoutId), new InMemoryMailer())
    } else await call(event.register, { code: org.code, tickets }, { context: bea })
    const services = createTestAuth()
    const holder =
      other === 'claimed'
        ? {
            ...testContext(
              services,
              await signUpVerifiedAndSignIn(services.auth, services.mailer, guest),
            ),
            mailer: new InMemoryMailer(),
          }
        : undefined
    const listed = (await ticketsOf(bea, org.code)).tickets
    const own = listed.find((ticket) => ticket.own)
    const theirs = listed.find((ticket) => !ticket.own)
    if (!own || !theirs) throw new Error('No Order of two tickets')
    bea.mailer.clear()
    return { org, bea, holder, guest, own: own.id, theirs: theirs.id }
  }

  /** The places taken on the Event's free Ticket Type; the paid one is counted apart. */
  async function freeCountOf(org: { owner: ORPCContext; id: string; ticketTypeId: string }) {
    const types = await ticketTypesOf(org.owner, org.id)
    return types.find((type) => type.id === org.ticketTypeId)?.registeredCount
  }

  function statusesOf(context: ORPCContext, eventId: string) {
    return registrationsOf(context, eventId).then((rows) =>
      Object.fromEntries(rows.map((row) => [row.id, row.status])),
    )
  }

  it.each([
    ['unnamed', 'theirs', null],
    ['named', 'theirs', 'Grace'],
    ['claimed', 'theirs', 'Cara'],
    ['named', 'own', null],
  ] as const)('lets the Buyer cancel a free ticket of an Order with an %s one: %s, emailing %s', async (other, which, emailed) => {
    const { org, bea, guest, own, theirs } = await beasOrder(other)
    const cancelled = which === 'own' ? own : theirs

    await cancelTicket(bea, org.code, cancelled)

    expect(await statusesOf(org.owner, org.id)).toEqual({
      [own]: which === 'own' ? 'cancelled' : 'active',
      [theirs]: which === 'own' ? 'active' : 'cancelled',
    })
    expect(
      (await call(event.listPersonal, { section: 'upcoming' }, { context: bea })).items,
    ).toMatchObject([{ status: which === 'own' ? 'others' : 'attending' }])
    expect((await ticketsOf(bea, org.code)).tickets).toMatchObject([
      { id: own, cancelled: which === 'own' },
      { id: theirs, cancelled: which === 'theirs' },
    ])
    expect(await freeCountOf(org)).toBe(1)
    expect(bea.mailer.sent.map((message) => message.to)).toEqual(
      emailed ? [[{ email: guest.email }]] : [],
    )
    if (emailed) {
      const [message] = bea.mailer.sent
      expect(message?.subject).toBe('Your ticket for Tech Summit was cancelled')
      const text = spaced(message?.text)
      expect(text).toContain('Bea cancelled your ticket for Tech Summit, which is on')
      expect(text).toContain('Was this a mistake? Ask Bea, or see')
      expect(text).not.toContain('Acme cancelled')
      expect(text).toContain(`http://localhost:3000/events/${org.eventSlug}`)
    }
  })

  it("lets an attendee cancel their own claimed ticket in someone else's Order, emailing nobody", async () => {
    const { org, bea, holder, own, theirs } = await beasOrder('claimed')
    if (!holder) throw new Error('Not claimed')

    await cancelTicket(holder, org.code, theirs)

    expect(await statusesOf(org.owner, org.id)).toEqual({ [own]: 'active', [theirs]: 'cancelled' })
    expect(await freeCountOf(org)).toBe(1)
    expect([...holder.mailer.sent, ...bea.mailer.sent]).toEqual([])
  })

  it.each([
    ['the attendee, the Buyer’s ticket', 'holder', 'own'],
    ['another Person', 'stranger', 'theirs'],
    ['a staff Member', 'staff', 'theirs'],
  ] as const)('answers NOT_FOUND to %s, changing nothing', async (_, caller, which) => {
    const { org, holder, own, theirs } = await beasOrder('claimed')
    const context =
      caller === 'holder'
        ? holder
        : caller === 'staff'
          ? await signedInMember(org.orgId, 'staff')
          : await signedInPerson('Stranger')
    if (!context) throw new Error('Not claimed')

    await expect(
      cancelTicket(context, org.code, which === 'own' ? own : theirs),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await statusesOf(org.owner, org.id)).toEqual({ [own]: 'active', [theirs]: 'active' })
    expect(await freeCountOf(org)).toBe(2)
  })

  it.each([
    ['the Buyer, their own', 'bea', 'own'],
    ['the Buyer, the attendee’s', 'bea', 'theirs'],
    ['the attendee, their own', 'holder', 'theirs'],
  ] as const)('refuses a paid ticket to %s with REGISTRATION_PAID', async (_, caller, which) => {
    const { org, bea, holder, own, theirs } = await beasOrder('claimed', { paid: true })
    const context = caller === 'bea' ? bea : holder
    if (!context) throw new Error('Not claimed')

    await expect(
      cancelTicket(context, org.code, which === 'own' ? own : theirs),
    ).rejects.toMatchObject({ code: 'REGISTRATION_PAID', defined: true })
    expect(await statusesOf(org.owner, org.id)).toEqual({ [own]: 'active', [theirs]: 'active' })
  })

  it.each([
    'owner',
    'admin',
  ] as const)('lets an %s cancel one paid ticket of the Order, telling its attendee the Org did', async (caller) => {
    const { org, holder, own, theirs } = await beasOrder('claimed', { paid: true })
    const context = await contextOf(caller, org)
    const mailer = new InMemoryMailer()

    await call(
      event.cancelAttendeeRegistration,
      { orgSlug: org.slug, code: org.code, registrationId: theirs },
      { context: { ...context, mailer } },
    )

    expect(await statusesOf(org.owner, org.id)).toEqual({ [own]: 'active', [theirs]: 'cancelled' })
    expect(await ticketTypesOf(org.owner, org.id)).toContainEqual(
      expect.objectContaining({ id: org.paidTicketTypeId, registeredCount: 1 }),
    )
    const [message] = mailer.sent
    expect(mailer.sent).toHaveLength(1)
    expect(message?.to).toEqual([{ email: await emailOf(holder ?? org.owner) }])
    expect(spaced(message?.text)).toContain('Acme cancelled your ticket for Tech Summit')
    expect(spaced(message?.text)).toContain(
      'Paid for it? Acme handles refunds. Write to them at help@acme.example.',
    )
  })

  it('lets the Buyer cancel the free ticket of a mixed Order and refuses the paid one', async () => {
    const org = await orgWithPaidTicketType()
    const bea = await signedInPerson('Bea')
    const tickets = [
      { ticketTypeId: org.ticketTypeId, dates: null, quantity: 1 },
      { ticketTypeId: org.paidTicketTypeId, dates: null, quantity: 1 },
    ]
    const { checkoutId } = await buy(bea, org, { tickets })
    await deliverStripeWebhook(checkoutCompleted(org.accountId, checkoutId), new InMemoryMailer())
    const rows = await registrationsOf(org.owner, org.id)
    const free = rows.find((row) => row.priceCents === 0)?.id ?? ''
    const paid = rows.find((row) => row.priceCents > 0)?.id ?? ''

    await expect(cancelTicket(bea, org.code, paid)).rejects.toMatchObject({
      code: 'REGISTRATION_PAID',
    })
    await cancelTicket(bea, org.code, free)

    expect(await statusesOf(org.owner, org.id)).toEqual({ [free]: 'cancelled', [paid]: 'active' })
  })

  it('refuses the free ticket of an Order still being paid with REGISTRATION_NOT_ACTIVE, freeing no place', async () => {
    const org = await orgWithPaidTicketType()
    const bea = await signedInPerson('Bea')
    const tickets = [
      { ticketTypeId: org.ticketTypeId, dates: null, quantity: 1 },
      { ticketTypeId: org.paidTicketTypeId, dates: null, quantity: 1 },
    ]
    await buy(bea, org, { tickets })
    const free = (await registrationsOf(org.owner, org.id)).find((row) => row.priceCents === 0)

    await expect(cancelTicket(bea, org.code, free?.id ?? '')).rejects.toMatchObject({
      code: 'REGISTRATION_NOT_ACTIVE',
      defined: true,
    })
    expect(await registrationsOf(org.owner, org.id)).toMatchObject([
      { status: 'pending' },
      { status: 'pending' },
    ])
    expect((await ticketTypesOf(org.owner, org.id)).map((type) => type.registeredCount)).toEqual([
      1, 1,
    ])
  })

  it('refuses once the Event has ended with REGISTRATION_CLOSED', async () => {
    const { org, bea, own, theirs } = await beasOrder('named')
    await moveEvent(org.owner, org.id, past)

    await expect(cancelTicket(bea, org.code, theirs)).rejects.toMatchObject({
      code: 'REGISTRATION_CLOSED',
      defined: true,
    })
    expect(await statusesOf(org.owner, org.id)).toEqual({ [own]: 'active', [theirs]: 'active' })
    expect(bea.mailer.sent).toEqual([])
  })
})

describe('event.listRegistrations', () => {
  function listRegistrations(
    context: ORPCContext,
    org: { slug: string; code: string },
    page: { cursor?: string; limit?: number } = {},
  ) {
    return call(
      event.listRegistrations,
      { orgSlug: org.slug, code: org.code, ...page },
      { context },
    )
  }

  it.each(refusals(null))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithPublishedEvent()
    await register(await signedInPerson('Ada'), org.code)
    const context = await contextOf(caller, org)

    const listed = listRegistrations(context, org)

    if (refusal) await expect(listed).rejects.toMatchObject({ code: refusal })
    else await expect(listed).resolves.toMatchObject({ items: [{ name: 'Ada' }] })
  })

  it('lists active and cancelled Registrations newest first, a page at a time, counting the active ones', async () => {
    const org = await orgWithPublishedEvent({ capacity: 10 })
    const ada = await signedInPerson('Ada')
    const bob = await signedInPerson('Bob')
    await register(ada, org.code)
    await register(bob, org.code)
    await cancelOwnTicket(bob, org.code)
    await register(bob, org.code)
    const bobEmail = await emailOf(bob)

    const first = await listRegistrations(org.owner, org, { limit: 2 })
    const second = await listRegistrations(org.owner, org, {
      limit: 2,
      cursor: first.nextCursor ?? '',
    })

    expect(first.items).toEqual([
      {
        id: expect.any(String),
        name: 'Bob',
        email: bobEmail,
        ticketType: 'General admission',
        look: 'aurora',
        registeredAt: expect.any(Date),
        status: 'active',
        priceCents: 0,
        paymentUrl: null,
        invoiceUrl: null,
        payment: null,
        checkCreditNote: false,
        checkedInAt: null,
        version: 0,
      },
      expect.objectContaining({ name: 'Bob', status: 'cancelled' }),
    ])
    expect(second).toEqual({
      items: [
        expect.objectContaining({ name: 'Ada', email: await emailOf(ada), status: 'active' }),
      ],
      nextCursor: null,
      needsRefundCount: 0,
    })
    const got = await call(event.get, { orgSlug: org.slug, code: org.code }, { context: org.owner })
    expect(got).toMatchObject({ registeredCount: 2, capacity: 10 })
  })

  it('names the Ticket Type of each pending, active and cancelled Registration, with its look', async () => {
    const org = await orgWithPaidTicketType()
    const [pia, ada, cas] = await Promise.all(['Pia', 'Ada', 'Cas'].map(signedInPerson))
    if (!pia || !ada || !cas) throw new Error('Not signed in')
    await buy(pia, org)
    await register(ada, org.code, org.ticketTypeId)
    await register(cas, org.code, org.ticketTypeId)
    await cancelOwnTicket(cas, org.code)

    const { items } = await listRegistrations(org.owner, org)

    expect(items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Pia',
          status: 'pending',
          ticketType: 'VIP',
          look: 'gold',
        }),
        expect.objectContaining({
          name: 'Ada',
          status: 'active',
          ticketType: 'General admission',
          look: 'aurora',
        }),
        expect.objectContaining({
          name: 'Cas',
          status: 'cancelled',
          ticketType: 'General admission',
          look: 'aurora',
        }),
      ]),
    )
  })

  it('shows the Buyer of each named ticket someone else holds, claimed or not, but not of their own', async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const { buyerEmail } = await orderForOthers(org)
    const buyer = { name: 'Ada', email: buyerEmail }

    const { items } = await listRegistrations(await signedInMember(org.orgId, 'staff'), org)

    const byName = new Map(items.map((item) => [item.name, item]))
    expect(byName.get('Grace')).toMatchObject({ buyer })
    expect(byName.get('Grace')).not.toHaveProperty('unclaimed')
    expect(byName.get('Lin')).toMatchObject({ unclaimed: true, buyer })
    expect(byName.get('Ada')).toMatchObject({ email: buyerEmail })
    expect(byName.get('Ada')).not.toHaveProperty('buyer')
  })

  it('shows Members each unnamed ticket with its Buyer, scoped to the host Org', async () => {
    const org = await orgWithPublishedEvent()
    const other = await ownedOrg()
    const buyer = await signedInPerson('Ada')
    await call(
      event.register,
      { code: org.code, tickets: [{ ticketTypeId: org.ticketTypeId, dates: null, quantity: 3 }] },
      { context: buyer },
    )
    const { items } = await listRegistrations(await signedInMember(org.orgId, 'staff'), org)
    expect(items).toHaveLength(3)
    const unnamed = items.filter((item) => item.name === null)
    expect(unnamed).toHaveLength(2)
    const email = await emailOf(buyer)
    for (const item of unnamed)
      expect(item).toMatchObject({ email: null, unclaimed: true, buyer: { name: 'Ada', email } })

    await expect(
      listRegistrations(other.owner, { slug: other.slug, code: org.code }),
    ).resolves.toEqual({ items: [], nextCursor: null, needsRefundCount: 0 })
  })
})

describe('event.cancelAttendeeRegistration', () => {
  function cancelAttendee(
    context: ORPCContext,
    org: { slug: string; code: string },
    registrationId: string,
  ) {
    return call(
      event.cancelAttendeeRegistration,
      { orgSlug: org.slug, code: org.code, registrationId },
      { context },
    )
  }

  /** An Org's Published Event and one attendee's active Registration for it. */
  async function withAttendee(input: PublishedEventInput = {}) {
    const org = await orgWithPublishedEvent(input)
    const attendee = await signedInPerson('Ada')
    await register(attendee, org.code)
    const [row] = await registrationsOf(org.owner, org.id)
    if (!row) throw new Error('Not registered')
    return { org, attendee, registrationId: row.id, email: await emailOf(attendee) }
  }

  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const { org, registrationId } = await withAttendee()
    const context = await contextOf(caller, org)

    const cancelled = cancelAttendee(context, org, registrationId)

    if (refusal) {
      await expect(cancelled).rejects.toMatchObject({ code: refusal })
      expect(await registeredCountOf(org.owner, org.id)).toBe(1)
    } else {
      await expect(cancelled).resolves.toBeUndefined()
      expect(await registeredCountOf(org.owner, org.id)).toBe(0)
    }
  })

  it('cancels as the organizer and emails the attendee, who can register again', async () => {
    const { org, attendee, registrationId, email } = await withAttendee({ capacity: 1 })

    await cancelAttendee(org.owner, org, registrationId)

    const listed = await call(
      event.listRegistrations,
      { orgSlug: org.slug, code: org.code },
      { context: org.owner },
    )
    expect(listed.items).toMatchObject([{ status: 'cancelled' }])
    expect(org.mailer.sent).toHaveLength(1)
    const [sent] = sentTo(org.mailer, email)
    expect(sent?.subject).toBe('Your ticket for Tech Summit was cancelled')
    expect(sent?.replyTo).toEqual({ email: 'help@acme.example' })
    const text = spaced(sent?.text)
    expect(text).toContain(
      'Acme cancelled your ticket for Tech Summit, which is on Wednesday 20 May 2099. Its code no longer works at the entrance.',
    )
    expect(text).toContain('Reply to this email or write to help@acme.example.')
    expect(text).toContain('Sent by Venuta for Acme.')
    for (const body of [sent?.text, sent?.html]) {
      expect(body).toContain(`http://localhost:3000/events/${org.eventSlug}`)
      expect(body).not.toMatch(/refund|paid/i)
    }

    await register(attendee, org.code)

    expect(await registeredCountOf(org.owner, org.id)).toBe(1)
  })

  it("says nothing of a code when an online Event's ticket is cancelled", async () => {
    const { org, registrationId } = await withAttendee({
      location: { kind: 'online', url: joinLink },
    })

    await cancelAttendee(org.owner, org, registrationId)

    expect(org.mailer.sent[0]?.text).toContain('cancelled your ticket')
    expect(org.mailer.sent[0]?.html).not.toMatch(/code|entrance/)
  })

  it.each([
    ['an unnamed ticket', 'its Buyer', { name: null, email: null }],
    ['a named, unclaimed ticket', 'its Attendee', { name: 'Guest', email: guestEmail('guest') }],
  ])('lists and cancels %s, emailing %s', async (_, __, { name, email }) => {
    const {
      org,
      attendee,
      registrationId,
      email: buyerEmail,
    } = await withAttendee({
      capacity: 1,
    })
    await org.owner
      .getDb()
      .update(schema.registration)
      .set({ personId: null, attendeeName: name, attendeeEmail: email })
      .where(eq(schema.registration.id, registrationId))

    const listed = await call(
      event.listRegistrations,
      { orgSlug: org.slug, code: org.code },
      { context: org.owner },
    )
    expect(listed.items).toMatchObject([{ id: registrationId, name, email, unclaimed: true }])
    expect((await viewOf(attendee, org.code)).viewer?.registered).toBe(false)
    await cancelAttendee(org.owner, org, registrationId)
    expect(await registeredCountOf(org.owner, org.id)).toBe(0)
    expect(org.mailer.sent.map((message) => message.to)).toEqual([[{ email: email ?? buyerEmail }]])
  })

  it('emails nobody when an organizer cancels their own ticket', async () => {
    const org = await orgWithPublishedEvent()
    await register(org.owner, org.code)
    const [row] = await registrationsOf(org.owner, org.id)
    org.mailer.clear()

    await cancelAttendee(org.owner, org, row?.id ?? '')

    expect(await registeredCountOf(org.owner, org.id)).toBe(0)
    expect(org.mailer.sent).toEqual([])
  })

  it('frees the place for someone else', async () => {
    const { org, registrationId } = await withAttendee({ capacity: 1 })

    await cancelAttendee(org.owner, org, registrationId)
    await register(await signedInPerson('Bob'), org.code)

    expect(await registeredCountOf(org.owner, org.id)).toBe(1)
  })

  it.each([
    [
      "another Org's owner",
      async (org: PublishedOrg) => {
        const other = await ownedOrg()
        return { context: other.owner, mailer: other.mailer, target: { ...org, slug: other.slug } }
      },
    ],
    [
      'the owner, naming another Event of the Org',
      async (org: PublishedOrg) => {
        const created = await call(
          event.create,
          { orgSlug: org.slug, event: summit },
          { context: org.owner },
        )
        const { shortCode } = await publish(org.owner, org.slug, created)
        return { context: org.owner, mailer: org.mailer, target: { ...org, code: shortCode } }
      },
    ],
  ])('answers NOT_FOUND to %s, changing nothing', async (_, arrange) => {
    const { org, registrationId } = await withAttendee()
    const { context, mailer, target } = await arrange(org)

    await expect(cancelAttendee(context, target, registrationId)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
    expect(await registrationsOf(org.owner, org.id)).toMatchObject([{ status: 'active' }])
    expect(await registeredCountOf(org.owner, org.id)).toBe(1)
    expect(mailer.sent).toEqual([])
  })

  it('refuses once the Event has ended with REGISTRATION_CLOSED', async () => {
    const { org, registrationId } = await withAttendee()
    await moveEvent(org.owner, org.id, past)

    await expect(cancelAttendee(org.owner, org, registrationId)).rejects.toMatchObject({
      code: 'REGISTRATION_CLOSED',
      defined: true,
    })
    expect(await registeredCountOf(org.owner, org.id)).toBe(1)
    expect(org.mailer.sent).toEqual([])
  })

  it('refuses a Registration the attendee already cancelled with REGISTRATION_NOT_ACTIVE', async () => {
    const { org, attendee, registrationId } = await withAttendee()
    await cancelOwnTicket(attendee, org.code)

    await expect(cancelAttendee(org.owner, org, registrationId)).rejects.toMatchObject({
      code: 'REGISTRATION_NOT_ACTIVE',
      status: 409,
      defined: true,
    })
    expect(await registeredCountOf(org.owner, org.id)).toBe(0)
    expect(org.mailer.sent).toEqual([])
  })

  it('lets only one of two organizers cancelling at once win, freeing one place and sending one email', async () => {
    const { org, registrationId } = await withAttendee()
    const admin = await signedInMember(org.orgId, 'admin')
    const mailer = new InMemoryMailer()

    const results = await Promise.allSettled([
      cancelAttendee({ ...org.owner, mailer }, org, registrationId),
      cancelAttendee({ ...onOwnConnection(admin), mailer }, org, registrationId),
    ])

    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({
      reason: { code: 'REGISTRATION_NOT_ACTIVE' },
    })
    expect(await registeredCountOf(org.owner, org.id)).toBe(0)
    expect(mailer.sent).toHaveLength(1)
  })

  it('keeps the cancel and logs when the email fails', async () => {
    const { org, registrationId, email } = await withAttendee()
    org.mailer.failFor(email)
    const send = vi.spyOn(org.mailer, 'send')
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    await cancelAttendee(org.owner, org, registrationId)

    expect(await registrationsOf(org.owner, org.id)).toMatchObject([{ status: 'cancelled' }])
    expect(log).toHaveBeenCalledWith(expect.stringContaining(org.code), [
      { id: registrationId, cause: 'rejected', status: 422 },
    ])
    expect(send).toHaveBeenCalledOnce()
    log.mockRestore()
  })
})

describe('event.getPublished for an attendee', () => {
  it('keeps support and removes the join link on cancellation, restoring access on re-registration', async () => {
    const org = await orgWithPublishedEvent({ location: { kind: 'online', url: joinLink } })
    const attendee = await signedInPerson('Attendee')
    const other = await signedInPerson('Other')
    await register(attendee, org.code)

    expect((await viewOf(attendee, org.code)).viewer).toMatchObject({
      hasTickets: true,
      joinLink: null,
    })
    expect(await ticketsOf(attendee, org.code)).toMatchObject({
      tickets: [{ ticketType: 'General admission', own: true }],
      joinLink,
      supportEmail: 'help@acme.example',
    })
    const empty = { tickets: [], invoices: [], joinLink: null, supportEmail: null, checkout: null }
    expect(await ticketsOf(other, org.code)).toMatchObject(empty)
    await expect(ticketsOf(signedOut(), org.code)).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
    await cancelOwnTicket(attendee, org.code)
    expect(await ticketsOf(attendee, org.code)).toMatchObject({
      tickets: [{ cancelled: true, edit: null }],
      supportEmail: 'help@acme.example',
      joinLink: null,
    })
    expect((await viewOf(attendee, org.code)).viewer).toMatchObject({
      cancelled: true,
      hasTickets: true,
    })
    expect((await viewOf(other, org.code)).viewer?.cancelled).toBe(false)
    await register(attendee, org.code)
    expect((await viewOf(attendee, org.code)).viewer).toMatchObject({
      registered: true,
      cancelled: false,
    })
    expect(await ticketsOf(attendee, org.code)).toMatchObject({
      joinLink,
      tickets: [{ cancelled: true }, { cancelled: false }],
    })
    expect(
      (await call(event.listPersonal, { section: 'upcoming' }, { context: attendee })).items,
    ).toMatchObject([{ status: 'attending' }])
  })

  it('shows all Order tickets only to their Buyer, even after cancelling their own ticket', async () => {
    const org = await orgWithPublishedEvent()
    const buyer = await signedInPerson('Ada')
    const tickets = [{ ticketTypeId: org.ticketTypeId, dates: null, quantity: 2 }]
    await call(event.register, { code: org.code, tickets }, { context: buyer })
    const own = { ticketType: 'General admission', own: true }
    const unnamed = { ticketType: 'General admission', own: false }
    expect((await ticketsOf(buyer, org.code)).tickets).toMatchObject([own, unnamed])
    expect((await ticketsOf(org.owner, org.code)).tickets).toEqual([])
    await call(event.register, { code: org.code, tickets, repeat: true }, { context: buyer })
    await cancelOwnTicket(buyer, org.code)
    expect((await ticketsOf(buyer, org.code)).tickets).toMatchObject([
      { ...own, cancelled: true },
      unnamed,
      unnamed,
      unnamed,
    ])
  })

  it('cancels one of a Person’s own tickets and leaves the others', async () => {
    const org = await orgWithPublishedEvent()
    const ada = await signedInPerson('Ada')
    const tickets = [{ ticketTypeId: org.ticketTypeId, dates: null, quantity: 1 }]
    await register(ada, org.code)
    await call(
      event.register,
      { code: org.code, tickets, repeat: true, forMe: true },
      { context: ada },
    )
    const [first, second] = (await ticketsOf(ada, org.code)).tickets
    if (!first || !second) throw new Error('Not two tickets')

    await cancelTicket(ada, org.code, first.id)

    expect((await ticketsOf(ada, org.code)).tickets).toMatchObject([
      { id: first.id, own: true, cancelled: true },
      { id: second.id, own: true, cancelled: false },
    ])
    expect(await call(event.ticketCodes, { code: org.code }, { context: ada })).toEqual([
      { id: second.id, checkInToken: expect.any(String) },
    ])
    expect((await viewOf(ada, org.code)).viewer).toMatchObject({ registered: true })
  })

  it('tells the Buyer whether each ticket is claimed, and its Attendee only of their own ticket', async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const { buyer, attendee } = await orderForOthers(org)

    expect((await ticketsOf(buyer, org.code)).tickets).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ attendeeName: 'Ada', own: true, claimed: true }),
        expect.objectContaining({ attendeeName: 'Grace', own: false, claimed: true }),
        expect.objectContaining({ attendeeName: 'Lin', own: false, claimed: false }),
      ]),
    )
    expect((await ticketsOf(attendee, org.code)).tickets).toEqual([
      {
        id: expect.any(String),
        attendeeName: 'Grace',
        ticketType: 'General admission',
        look: 'aurora',
        days: null,
        sessions: [],
        priceCents: 0,
        orderId: null,
        number: null,
        orderNumber: null,
        own: true,
        claimed: true,
        cancelled: false,
        checkedIn: false,
        edit: null,
        closed: null,
      },
    ])
  })

  it('shows a full Event as sold out until a place is freed', async () => {
    const org = await orgWithPublishedEvent({ capacity: 1 })
    const attendee = await signedInPerson('Attendee')
    expect((await viewOf(signedOut(), org.code)).event.sales.state).toBe('on_sale')

    await register(attendee, org.code)
    expect((await viewOf(signedOut(), org.code)).event.sales.state).toBe('sold_out')

    await cancelOwnTicket(attendee, org.code)
    expect((await viewOf(signedOut(), org.code)).event.sales.state).toBe('on_sale')
  })
})

describe('event.listPersonal', () => {
  it('claims waiting tickets across Orgs once, except a checked-in ticket', async () => {
    const mailer = new InMemoryMailer()
    const context = { ...(await signedInPerson('Ada')), mailer }
    const ada = { name: 'Ada', email: await emailOf(context) }
    const first = await orgWithPublishedEvent({ namedTickets: true })
    const second = await orgWithPublishedEvent({ namedTickets: true })
    const marked = await orgWithPublishedEvent({ namedTickets: true })
    for (const org of [first, second, marked]) await orderNamedTickets(org, [ada])
    const [ticket] = await registrationsOf(marked.owner, marked.id)
    if (!ticket) throw new Error('Missing ticket')
    await markCheckedIn(marked.owner, ticket.id)
    for (let visit = 0; visit < 2; visit++) {
      const page = await call(event.listPersonal, { section: 'upcoming' }, { context })
      expect(page.items.map((item) => item.shortCode).sort()).toEqual(
        [first.code, second.code].sort(),
      )
    }
    expect(mailer.sent).toMatchObject([
      { to: [{ email: ada.email }] },
      { to: [{ email: ada.email }] },
    ])
    expect((await ticketsOf(first.owner, first.code)).tickets).toMatchObject([{ edit: null }])
  })

  it('lists an Event once and marks only Buyers without their own ticket', async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    await orderNamedTickets(org, [
      { name: 'Ada', email: guestEmail('ada') },
      { name: 'Lin', email: guestEmail('lin') },
    ])
    const mixed = await orgWithPublishedEvent({ namedTickets: true })
    const { buyer } = await orderForOthers(mixed)
    for (const [context, status] of [
      [org.owner, 'others'],
      [buyer, 'attending'],
    ] as const) {
      expect(await call(event.listPersonal, { section: 'upcoming' }, { context })).toMatchObject({
        items: [{ status }],
      })
    }
  })

  it("shows the Person's own ticket in front, or the first live one of their Order", async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const vip = await addFreeTicketType(org)
    const buyer = await signedInPerson('Ada')
    const guest = await signedInPerson('Lin')
    const attendee = async (name: string, context = buyer) => ({
      name,
      email: await emailOf(context),
    })
    await call(
      event.register,
      {
        code: org.code,
        tickets: [
          {
            ticketTypeId: org.ticketTypeId,
            dates: null,
            quantity: 1,
            attendees: [{ name: 'Bo', email: guestEmail('bo') }],
          },
          {
            ticketTypeId: vip.id,
            dates: null,
            quantity: 1,
            attendees: [await attendee('Lin', guest)],
          },
        ],
      },
      { context: buyer },
    )
    const shown = async (context: typeof buyer) => {
      const { items } = await call(event.listPersonal, { section: 'upcoming' }, { context })
      expect((await ticketsOf(context, org.code)).item).toEqual(items[0])
      return items[0]
    }

    expect(await shown(buyer)).toMatchObject({ ticketType: 'General admission', look: 'aurora' })
    expect(await shown(guest)).toMatchObject({ ticketType: vip.name, look: vip.look })

    const [first] = (await ticketsOf(buyer, org.code)).tickets
    if (!first) throw new Error('No ticket')
    await call(
      event.cancelRegistration,
      { code: org.code, registrationId: first.id },
      { context: buyer },
    )
    expect(await shown(buyer)).toMatchObject({ ticketType: vip.name, status: 'others' })
  })

  it('pages ended Events newest first across Orgs and keeps an ongoing one upcoming', async () => {
    const context = await signedInPerson('Ada')
    const older = await orgWithPublishedEvent()
    const recent = await orgWithPublishedEvent()
    const now = await orgWithPublishedEvent()
    for (const org of [older, recent, now]) await register(context, org.code)
    await moveEvent(older.owner, older.id, past)
    await moveEvent(recent.owner, recent.id, {
      startsAt: new Date('2021-01-01'),
      endsAt: new Date('2021-01-02'),
    })
    await moveEvent(now.owner, now.id, { startsAt: past.startsAt, endsAt: new Date('2099-01-02') })
    const first = await call(event.listPersonal, { section: 'collection', limit: 1 }, { context })
    expect(first).toMatchObject({
      items: [{ shortCode: recent.code }],
      nextCursor: expect.any(String),
    })
    expect(
      await call(
        event.listPersonal,
        { section: 'collection', cursor: first.nextCursor ?? '' },
        { context },
      ),
    ).toMatchObject({ items: [{ shortCode: older.code }], nextCursor: null })
    expect(await call(event.listPersonal, { section: 'upcoming' }, { context })).toMatchObject({
      items: [{ shortCode: now.code }],
    })
  })

  it("moves an ended Event's ticket to its holders' collections, checked in or not, and to nobody else's", async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const vip = await addFreeTicketType(org)
    const buyer = await signedInPerson('Ada')
    const guest = await signedInPerson('Lin')
    const onlyBought = await signedInPerson('Bo')
    const named = async (name: string, context: ORPCContext) => ({
      name,
      email: await emailOf(context),
    })
    const order = (context: ORPCContext, tickets: OrderTickets) =>
      call(event.register, { code: org.code, tickets }, { context })
    await order(buyer, [
      {
        ticketTypeId: org.ticketTypeId,
        dates: null,
        quantity: 1,
        attendees: [{ name: 'Kim', email: guestEmail('kim') }],
      },
      { ticketTypeId: vip.id, dates: null, quantity: 1, attendees: [await named('Ada', buyer)] },
    ])
    await order(onlyBought, [
      {
        ticketTypeId: org.ticketTypeId,
        dates: null,
        quantity: 1,
        attendees: [await named('Lin', guest)],
      },
    ])
    const sections = async (context: ORPCContext) => {
      const read = async (section: 'upcoming' | 'collection' | 'otherPast') =>
        (await call(event.listPersonal, { section }, { context })).items.map(
          ({ ticketType, look, status }) => ({ ticketType, look, status }),
        )
      return {
        upcoming: await read('upcoming'),
        collection: await read('collection'),
        otherPast: await read('otherPast'),
      }
    }
    const adas = { ticketType: vip.name, look: vip.look, status: 'attending' }
    const lins = { ticketType: 'General admission', look: 'aurora', status: 'attending' }
    expect(await sections(buyer)).toEqual({ upcoming: [adas], collection: [], otherPast: [] })
    expect(await sections(guest)).toEqual({ upcoming: [lins], collection: [], otherPast: [] })
    const own = (await ticketsOf(guest, org.code)).tickets.find((ticket) => ticket.own)
    if (!own) throw new Error('No ticket')
    await markCheckedIn(org.owner, own.id)

    await moveEvent(org.owner, org.id, past)

    expect(await sections(buyer)).toEqual({ upcoming: [], collection: [adas], otherPast: [] })
    expect(await sections(guest)).toEqual({ upcoming: [], collection: [lins], otherPast: [] })
    expect(await sections(onlyBought)).toEqual({
      upcoming: [],
      collection: [],
      otherPast: [{ ...lins, status: 'others' }],
    })
    for (const context of [org.owner, await signedInPerson('Eve')]) {
      expect(await sections(context)).toEqual({ upcoming: [], collection: [], otherPast: [] })
    }
  })

  it('keeps cancelled tickets and Cancelled Events out of the collection, listed apart', async () => {
    const context = await signedInPerson('Ada')
    const kept = await orgWithPublishedEvent()
    const ticketCancelled = await orgWithPublishedEvent()
    const eventCancelled = await orgWithPublishedEvent()
    for (const org of [kept, ticketCancelled, eventCancelled]) await register(context, org.code)
    await cancelOwnTicket(context, ticketCancelled.code)
    await cancelEvent(eventCancelled.owner, eventCancelled, eventCancelled.current.version)
    for (const org of [kept, ticketCancelled, eventCancelled]) {
      await moveEvent(org.owner, org.id, past)
    }
    const read = async (section: 'collection' | 'otherPast') =>
      (await call(event.listPersonal, { section }, { context })).items.map(
        ({ shortCode, status }) => [shortCode, status],
      )
    expect(await read('collection')).toEqual([[kept.code, 'attending']])
    expect(Object.fromEntries(await read('otherPast'))).toEqual({
      [ticketCancelled.code]: 'ticket_cancelled',
      [eventCancelled.code]: 'cancelled',
    })
  })
})

describe('event.listPersonal upcoming', () => {
  it("lists the Person's Events that haven't ended, soonest first, across Orgs", async () => {
    const attendee = await signedInPerson('Attendee')
    const later = await orgWithPublishedEvent({
      title: 'Later',
      startsAt: '2099-06-01T09:00',
      endsAt: '2099-06-01T17:00',
    })
    const sooner = await orgWithPublishedEvent({ title: 'Sooner' })
    const cancelled = await orgWithPublishedEvent({ title: 'Cancelled Registration' })
    const ended = await orgWithPublishedEvent({ title: 'Ended' })
    const eventCancelled = await orgWithPublishedEvent({ title: 'Cancelled Event' })
    const notRegistered = await orgWithPublishedEvent({ title: 'Not registered' })
    for (const org of [later, sooner, cancelled, ended, eventCancelled]) {
      await register(attendee, org.code)
    }
    await cancelOwnTicket(attendee, cancelled.code)
    await moveEvent(ended.owner, ended.id, past)
    await cancelEvent(eventCancelled.owner, eventCancelled, eventCancelled.current.version)
    await register(await signedInPerson('Someone else'), notRegistered.code)

    const upcoming = await call(event.listPersonal, { section: 'upcoming' }, { context: attendee })
    expect(upcoming.items).toHaveLength(4)
    expect(upcoming.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ title: 'Later', slug: later.eventSlug, status: 'attending' }),
        expect.objectContaining({ shortCode: cancelled.code, status: 'ticket_cancelled' }),
        expect.objectContaining({ shortCode: eventCancelled.code, status: 'cancelled' }),
      ]),
    )
    const attending = upcoming.items.filter(({ status }) => status === 'attending')
    expect(attending.map(({ title }) => title)).toEqual(['Sooner', 'Later'])
    expect(attending[0]).toEqual({
      title: 'Sooner',
      orgName: expect.any(String),
      ticketType: 'General admission',
      look: 'aurora',
      days: null,
      coverUrl: null,
      bannerUrl: null,
      startsAt: new Date('2099-05-20T06:00:00Z'),
      endsAt: new Date('2099-05-20T14:00:00Z'),
      timeZone: 'Europe/Athens',
      status: 'attending',
      venueName: 'Megaron',
      venueAddress: 'Vasilissis Sofias, Athens',
      shortCode: sooner.code,
      slug: sooner.eventSlug,
    })
  })

  it("shows no Org, not even the host, its attendees' Registrations", async () => {
    const org = await orgWithPublishedEvent()
    const other = await ownedOrg()
    await register(await signedInPerson('Attendee'), org.code)
    const cancelled = await signedInPerson('Cancelled')
    await register(cancelled, org.code)
    await cancelOwnTicket(cancelled, org.code)

    for (const context of [
      org.owner,
      await signedInMember(org.orgId, 'admin'),
      await signedInMember(org.orgId, 'staff'),
      other.owner,
    ]) {
      expect(await ticketsOf(context, org.code)).toMatchObject({
        item: null,
        tickets: [],
        supportEmail: null,
      })
      expect((await call(event.listPersonal, { section: 'upcoming' }, { context })).items).toEqual(
        [],
      )
    }
  })

  it('refuses a signed-out visitor', async () => {
    await expect(
      call(event.listPersonal, { section: 'collection' }, { context: signedOut() }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
  })
})

describe('event.changeStatus with Registrations', () => {
  it('refuses to move a Published Event with active Registrations to Draft, until they cancel', async () => {
    const org = await orgWithPublishedEvent()
    const attendee = await signedInPerson('Attendee')
    await register(attendee, org.code)
    const toDraft = () =>
      call(
        event.changeStatus,
        { orgSlug: org.slug, code: org.code, version: org.current.version, status: 'draft' },
        { context: org.owner },
      )

    await expect(toDraft()).rejects.toMatchObject({
      code: 'EVENT_HAS_REGISTRATIONS',
      status: 409,
      defined: true,
    })
    const [stored] = await org.owner
      .getDb()
      .select()
      .from(schema.event)
      .where(and(eq(schema.event.id, org.id)))
    expect(stored?.status).toBe('published')

    await cancelOwnTicket(attendee, org.code)

    await expect(toDraft()).resolves.toMatchObject({ status: 'draft' })
  })

  it('never both registers a Person and moves the Event to Draft when they race', async () => {
    const org = await orgWithPublishedEvent()
    const attendee = onOwnConnection(await signedInPerson('Attendee'))
    const outcomes = []
    for (let round = 0; round < 5; round++) {
      const created = await call(
        event.create,
        { orgSlug: org.slug, event: summit },
        { context: org.owner },
      )
      const { shortCode, version } = await publish(org.owner, org.slug, created)

      const results = await Promise.allSettled([
        register(attendee, shortCode),
        call(
          event.changeStatus,
          { orgSlug: org.slug, code: shortCode, version, status: 'draft' },
          { context: org.owner },
        ),
      ])

      const [stored] = await org.owner
        .getDb()
        .select({ status: schema.event.status })
        .from(schema.event)
        .where(eq(schema.event.id, created.id))
      outcomes.push({
        succeeded: results.filter((result) => result.status === 'fulfilled').length,
        status: stored?.status,
        registered: await registeredCountOf(org.owner, created.id),
      })
    }

    expect(outcomes).toEqual(
      outcomes.map(({ status }) => ({
        succeeded: 1,
        status,
        registered: status === 'published' ? 1 : 0,
      })),
    )
  })
})

describe('event.cancel', () => {
  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const { org } = await withAttendees()
    const context = await contextOf(caller, org)

    const cancelled = cancelEvent(context, org, org.current.version)

    if (refusal) {
      await expect(cancelled).rejects.toMatchObject({ code: refusal })
      expect((await viewOf(org.owner, org.code)).event.status).toBe('published')
      expect(await registeredCountOf(org.owner, org.id)).toBe(2)
    } else {
      await expect(cancelled).resolves.toMatchObject({ status: 'cancelled', registeredCount: 0 })
    }
  })

  it('cancels every active Registration as the organizer, setting its registered count to 0, and emails each of those attendees once', async () => {
    const { org, ada, emails } = await withAttendees()
    const [adaEmail, bobEmail, carolEmail] = emails
    const organizer = await personByEmail(org.owner.getDb(), await emailOf(org.owner))

    const cancelled = await cancelEvent(org.owner, org, org.current.version)

    expect(cancelled).toMatchObject({
      status: 'cancelled',
      version: org.current.version + 1,
      registeredCount: 0,
    })
    expect(await registeredCountOf(org.owner, org.id)).toBe(0)
    const rows = await registrationsOf(org.owner, org.id)
    expect(rows.map((row) => row.status)).toEqual(['cancelled', 'cancelled', 'cancelled'])
    expect(rows.filter((row) => row.cancelledBy === organizer?.id)).toHaveLength(2)
    expect(org.mailer.sent.flatMap((sent) => sent.to.map((to) => to.email)).sort()).toEqual(
      [adaEmail, bobEmail].sort(),
    )
    expect(sentTo(org.mailer, carolEmail ?? '')).toEqual([])
    const [sent] = sentTo(org.mailer, adaEmail ?? '')
    expect(sent?.subject).toBe('Tech Summit is cancelled')
    expect(sent?.replyTo).toEqual({ email: 'help@acme.example' })
    const text = spaced(sent?.text)
    expect(text).toContain(
      "Acme cancelled it, so it won't take place on Wednesday 20 May 2099. Your ticket is cancelled too.",
    )
    expect(text).toContain('Reply to this email or write to help@acme.example.')
    expect(text).toContain('Sent by Venuta for Acme.')
    const upcoming = await call(event.listPersonal, { section: 'upcoming' }, { context: ada })
    expect(upcoming.items).toMatchObject([{ shortCode: org.code, status: 'cancelled' }])
    expect((await viewOf(ada, org.code)).viewer).toMatchObject({ registered: false })
  })

  it('emails the other attendees when one email fails, logging the failed Person id and the cause', async () => {
    const { org, emails } = await withAttendees()
    const [adaEmail = '', bobEmail = ''] = emails
    const ada = await personByEmail(org.owner.getDb(), adaEmail)
    org.mailer.failFor(adaEmail)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    await cancelEvent(org.owner, org, org.current.version)

    expect(org.mailer.sent.map((sent) => sent.to)).toEqual([[{ email: bobEmail }]])
    expect(log).toHaveBeenCalledOnce()
    expect(log).toHaveBeenCalledWith(expect.stringContaining(org.code), [
      { id: ada?.id, cause: 'rejected', status: 422 },
    ])
    log.mockRestore()
  })

  it('cancels an Event nobody registered for, sending nothing', async () => {
    const org = await orgWithPublishedEvent()

    await cancelEvent(org.owner, org, org.current.version)

    expect((await viewOf(org.owner, org.code)).event.status).toBe('cancelled')
    expect(org.mailer.sent).toEqual([])
  })

  it.each([
    [
      'an Event that has started',
      'EVENT_STARTED',
      async (org: PublishedOrg) => {
        await moveEvent(org.owner, org.id, {
          startsAt: new Date(Date.now() - 60_000),
          endsAt: new Date(Date.now() + 3_600_000),
        })
        return versionOf(org)
      },
    ],
    [
      'an Event changed since it was loaded',
      'EVENT_CONFLICT',
      async (org: PublishedOrg) => {
        await call(
          event.update,
          { orgSlug: org.slug, code: org.code, version: org.current.version, event: summit },
          { context: org.owner },
        )
        return org.current.version
      },
    ],
  ] as const)('refuses %s with %s, changing nothing', async (_, code, arrange) => {
    const { org } = await withAttendees()
    const version = await arrange(org)

    await expect(cancelEvent(org.owner, org, version)).rejects.toMatchObject({
      code,
      status: 409,
      defined: true,
    })
    expect((await viewOf(org.owner, org.code)).event.status).toBe('published')
    expect(await registeredCountOf(org.owner, org.id)).toBe(2)
    expect(org.mailer.sent).toEqual([])
  })

  it.each([
    ['a Draft Event', 'draft'],
    ['a Cancelled Event', 'cancelled'],
  ] as const)('refuses to cancel %s with EVENT_CONFLICT', async (_, status) => {
    const org = await orgWithPublishedEvent({}, { draft: status === 'draft' })
    if (status === 'cancelled') await cancelEvent(org.owner, org, org.current.version)
    const version = await versionOf(org)

    await expect(cancelEvent(org.owner, org, version)).rejects.toMatchObject({
      code: 'EVENT_CONFLICT',
      defined: true,
    })
    const found = await call(
      event.get,
      { orgSlug: org.slug, code: org.code },
      { context: org.owner },
    )
    expect(found).toMatchObject({ status, version })
  })

  it("can't cancel another Org's Event, even as that Org's owner by its code", async () => {
    const { org } = await withAttendees()
    const other = await ownedOrg()

    await expect(
      cancelEvent(other.owner, { ...org, slug: other.slug }, org.current.version),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect((await viewOf(org.owner, org.code)).event.status).toBe('published')
    expect(await registeredCountOf(org.owner, org.id)).toBe(2)
    expect(other.mailer.sent).toEqual([])
  })

  it('never leaves an active Registration on a Cancelled Event when registering races the cancel', async () => {
    const org = await orgWithPublishedEvent()
    const attendee = onOwnConnection(await signedInPerson('Attendee'))
    const outcomes = []
    for (let round = 0; round < 5; round++) {
      const created = await call(
        event.create,
        { orgSlug: org.slug, event: summit },
        { context: org.owner },
      )
      const { shortCode, version } = await publish(org.owner, org.slug, created)

      await Promise.allSettled([
        register(attendee, shortCode),
        cancelEvent(org.owner, { slug: org.slug, code: shortCode }, version),
      ])

      const active = (await registrationsOf(org.owner, created.id)).filter(
        (registration) => registration.status === 'active',
      )
      outcomes.push({
        active: active.length,
        registered: await registeredCountOf(org.owner, created.id),
      })
    }

    expect(outcomes).toEqual(outcomes.map(() => ({ active: 0, registered: 0 })))
  })
})

describe('event.update with Registrations', () => {
  function update(context: ORPCContext, org: PublishedOrg, input: Partial<EventFormInput>) {
    return call(
      event.update,
      {
        orgSlug: org.slug,
        code: org.code,
        version: org.current.version,
        event: { ...summit, ...input },
      },
      { context },
    )
  }

  const online = { kind: 'online', url: joinLink } as const
  const newLink = { kind: 'online', url: 'https://meet.example.com/moved' } as const
  const romantso = { kind: 'in_person', venueName: 'Romantso', address: 'Anaxagora 3' } as const

  it('emails only the unpaid Buyer, without either join link or a calendar file', async () => {
    const org = await orgWithPaidTicketType({ namedTickets: true, location: online })
    const buyer = await signedInPerson('Buyer')
    const attendees = [guestNamed('Ada'), guestNamed('Bea')]
    const checkout = await buy(buyer, org, {
      tickets: [{ ticketTypeId: org.paidTicketTypeId, dates: null, quantity: 2, attendees }],
    })

    await update(org.owner, org, {
      namedTickets: true,
      location: newLink,
      endsAt: '2099-05-20T18:00',
    })

    expect(org.mailer.sent).toHaveLength(1)
    const [sent] = sentTo(org.mailer, await emailOf(buyer))
    expect(sent?.subject).toBe('New time and join link for Tech Summit')
    expect(spaced(sent?.text)).toContain("Your order hasn't been paid yet")
    expect(spaced(sent?.text)).toContain('09:00 – 18:00')
    expect(spaced(sent?.text)).toContain('09:00 – 17:00')
    expect(sent?.attachments).toBeUndefined()
    expect(sent?.html).not.toContain('link is inside')
    for (const link of [joinLink, newLink.url]) {
      expect(sent?.text).not.toContain(link)
      expect(sent?.html).not.toContain(link)
    }
    expect(checkout.status).toBe('open')
    await deliverStripeWebhook(checkoutCompleted(org.accountId, checkout.checkoutId), org.mailer)
    expect(await registrationsOf(org.owner, org.id)).toMatchObject([
      { status: 'active' },
      { status: 'active' },
    ])
  })

  it('sends only the holder email to a paid ticket holder still paying for another Order', async () => {
    const org = await orgWithPaidTicketType()
    const buyer = await signedInPerson('Buyer')
    const paid = await buy(buyer, org)
    await deliverStripeWebhook(checkoutCompleted(org.accountId, paid.checkoutId), org.mailer)
    await buy(buyer, org, { repeat: true })
    org.mailer.clear()

    await update(org.owner, org, { location: online })

    expect(org.mailer.sent).toHaveLength(1)
    const [sent] = sentTo(org.mailer, await emailOf(buyer))
    expect(sent?.text).toContain(joinLink)
    expect(sent?.attachments?.[0]?.contentType).toBe('text/calendar')
  })

  it('emails each live ticket holder once when the Event moves and again when it is cancelled', async () => {
    const org = await orgWithPaidTicketType({ namedTickets: true })
    const { code, ticketTypeId } = org
    const guest = { name: 'Grace', email: guestEmail('grace') }
    await call(
      event.register,
      { code, tickets: [{ ticketTypeId, dates: null, quantity: 1, attendees: [guest] }] },
      { context: await signedInPerson('Grace’s Buyer') },
    )
    const current = await update(org.owner, org, { namedTickets: false })
    const claimed = await signedInPerson('Ada')
    const buyer = await signedInPerson('Buyer')
    const tickets = [{ ticketTypeId, dates: null, quantity: 3 }]
    await call(event.register, { code, tickets }, { context: claimed })
    await call(event.register, { code, tickets }, { context: buyer })
    await cancelOwnTicket(buyer, code)
    await buy(claimed, org, { repeat: true })
    const other = await orgWithPaidTicketType()
    await buy(await signedInPerson('Elsewhere'), other)
    const expired = await buy(await signedInPerson('Expired'), org)
    await deliverStripeWebhook(checkoutExpired(org.accountId, expired.checkoutId), org.mailer)

    const expected = [await emailOf(claimed), guest.email, await emailOf(buyer)].sort()
    const recipients = () => org.mailer.sent.flatMap((sent) => sent.to.map((to) => to.email)).sort()
    const changed = await update(
      org.owner,
      { ...org, current },
      {
        startsAt: '2099-05-20T10:00',
        location: online,
      },
    )

    expect(changed.registeredCount).toBe(7)
    expect(recipients()).toEqual(expected)
    for (const sent of org.mailer.sent) {
      expect(sent.to).toHaveLength(1)
      expect(sent.text).toContain(joinLink)
      expect(sent.attachments?.[0]?.content).toContain(`LOCATION:${joinLink}`)
    }

    org.mailer.clear()
    await cancelEvent(org.owner, org, changed.version)
    expect(recipients()).toEqual(expected)
    expect(await registrationsOf(org.owner, org.id)).toMatchObject(
      Array(9).fill({ status: 'cancelled' }),
    )
  })

  it.each<[string, Partial<EventFormInput>, string, EventFormInput['location']?]>([
    ['start', { startsAt: '2099-05-20T10:00' }, 'time'],
    ['end', { endsAt: '2099-05-20T18:00' }, 'time'],
    ['time zone', { timeZone: 'Europe/London' }, 'time'],
    ['location', { location: online }, 'place'],
    ['start and location', { startsAt: '2099-05-20T10:00', location: online }, 'time and place'],
    ['venue', { location: romantso }, 'place'],
    ['location from online to a venue', { location: romantso }, 'place', online],
    ['join link', { location: newLink }, 'join link', online],
    [
      'start and join link',
      { startsAt: '2099-05-20T10:00', location: newLink },
      'time and join link',
      online,
    ],
  ])('emails each active attendee once when the %s changes', async (_, change, changed, location) => {
    const { org, emails } = await withAttendees(location && { location })
    const [adaEmail, bobEmail] = emails

    await update(org.owner, org, change)

    expect(org.mailer.sent.flatMap((sent) => sent.to.map((to) => to.email)).sort()).toEqual(
      [adaEmail, bobEmail].sort(),
    )
    const [sent] = org.mailer.sent
    expect(sent?.subject).toBe(`New ${changed} for Tech Summit`)
    expect(spaced(sent?.text)).toContain(`Tech Summit has a new ${changed} Your ticket is still`)
  })

  it("shows the old and new times in the Event's zone, with a calendar file that updates the entry", async () => {
    const { org, emails } = await withAttendees()

    const updated = await update(org.owner, org, {
      startsAt: '2099-05-21T10:00',
      endsAt: '2099-05-21T18:00',
      timeZone: 'Europe/Helsinki',
    })

    const [sent] = sentTo(org.mailer, emails[0] ?? '')
    const text = spaced(sent?.text)
    expect(text).toContain(
      'When Thursday 21 May 2099, 10:00 – 18:00 Helsinki time (GMT+3) Was: Wednesday 20 May 2099, 09:00 – 17:00, Athens time (GMT+3)',
    )
    expect(text).not.toContain('Where')
    expect(text).toContain(`http://localhost:3000/my-tickets?event=${org.eventSlug}`)
    expect(text).toContain('Reply to this email or write to help@acme.example.')
    expect(text).toContain('Sent by Venuta for Acme.')
    expect(sent?.replyTo).toEqual({ email: 'help@acme.example' })
    expect(sent?.attachments).toEqual([
      {
        filename: `${org.eventSlug}.ics`,
        contentType: 'text/calendar',
        content: expect.any(String),
      },
    ])
    const ics = String(sent?.attachments?.[0]?.content).replaceAll('\r\n ', '')
    expect(ics).toContain(`UID:${org.id}@localhost:3000`)
    expect(ics).toContain('DTSTART:20990521T070000Z')
    expect(ics).toContain(`SEQUENCE:${updated.version}`)
    expect(updated.version).toBeGreaterThan(org.current.version)
  })

  it('names both offsets when the clocks change during the Event', async () => {
    const { org } = await withAttendees()

    await update(org.owner, org, {
      startsAt: '2099-03-28T12:00',
      endsAt: '2099-03-29T12:00',
      timeZone: 'Europe/London',
    })

    expect(spaced(org.mailer.sent[0]?.text)).toContain(
      'Saturday 28 March 2099, 12:00 – Sunday 29 March 2099, 12:00 London time (GMT, then GMT+1)',
    )
  })

  it('shows the old and new location, and no times when they stayed', async () => {
    const { org, emails } = await withAttendees()

    await update(org.owner, org, { location: online })

    const [sent] = sentTo(org.mailer, emails[0] ?? '')
    expect(spaced(sent?.text)).toContain(
      `Where Online ${joinLink} Was: Megaron, Vasilissis Sofias, Athens`,
    )
    expect(sent?.text).not.toContain('When')
    expect(sent?.attachments?.[0]?.content).toContain(`LOCATION:${joinLink}`)
  })

  it('names the end day of an Event that ends on another one, and links to the way to a new venue', async () => {
    const { org } = await withAttendees()

    await update(org.owner, org, {
      endsAt: '2099-05-21T02:00',
      location: { kind: 'in_person', venueName: 'Romantso', address: 'Anaxagora 3\nAthens' },
    })

    const text = spaced(org.mailer.sent[0]?.text)
    expect(text).toContain(
      'Wednesday 20 May 2099, 09:00 – Thursday 21 May 2099, 02:00 Athens time (GMT+3) Was: Wednesday 20 May 2099, 09:00 – 17:00',
    )
    expect(text).toContain(
      'Romantso Anaxagora 3, Athens · Get directions https://www.google.com/maps/search/?api=1&query=Romantso%2C+Anaxagora+3%2C+Athens',
    )
  })

  it('sends nothing when only the title or description change', async () => {
    const { org } = await withAttendees()

    await update(org.owner, org, { title: 'Tech Summit 2099', description: 'New talks.' })

    expect(org.mailer.sent).toEqual([])
  })

  it('sends nothing when nobody is registered any more', async () => {
    const org = await orgWithPublishedEvent()
    const attendee = await signedInPerson('Attendee')
    await register(attendee, org.code)
    await cancelOwnTicket(attendee, org.code)
    org.mailer.clear()

    await update(org.owner, org, { startsAt: '2099-05-20T10:00' })

    expect(org.mailer.sent).toEqual([])
  })

  it("can't change another Org's Event by its code, sending nothing", async () => {
    const { org } = await withAttendees()
    const other = await ownedOrg()

    await expect(
      update(other.owner, { ...org, slug: other.slug }, { startsAt: '2099-05-20T10:00' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(org.mailer.sent).toEqual([])
    expect(other.mailer.sent).toEqual([])
  })
})

describe('an Event with a checked-in ticket', () => {
  const online = { kind: 'online', url: joinLink } as const

  /** `withAttendees`, with one of its active tickets checked in. */
  async function withCheckIn() {
    const arranged = await withAttendees()
    const { org } = arranged
    const ticket = (await registrationsOf(org.owner, org.id)).find((row) => row.status === 'active')
    if (!ticket) throw new Error('No active ticket')
    const checkedInAt = new Date('2099-05-01T09:30:00Z')
    await markCheckedIn(org.owner, ticket.id, checkedInAt)
    return { ...arranged, ticket, checkedInAt }
  }

  function update(context: ORPCContext, org: PublishedOrg, input: Partial<EventFormInput>) {
    return call(
      event.update,
      {
        orgSlug: org.slug,
        code: org.code,
        version: org.current.version,
        event: { ...summit, ...input },
      },
      { context },
    )
  }

  function get(context: ORPCContext, org: { slug: string; code: string }) {
    return call(event.get, { orgSlug: org.slug, code: org.code }, { context })
  }

  it.each(
    refusals('FORBIDDEN').map(([caller, refusal]) => [caller, refusal ?? 'EVENT_HAS_CHECK_INS']),
  )('refuses moving it online as %s with %s, changing nothing and emailing nobody', async (caller, code) => {
    const { org, emails } = await withCheckIn()
    const before = await registrationsOf(org.owner, org.id)
    // On the owner's mailer, so it sees anything the call sends.
    const context = { ...(await contextOf(caller, org)), mailer: org.mailer }

    await expect(update(context, org, { location: online })).rejects.toMatchObject({
      code,
      defined: code === 'EVENT_HAS_CHECK_INS',
    })

    expect(await get(org.owner, org)).toMatchObject({
      status: 'published',
      version: org.current.version,
      location: summit.location,
      registeredCount: 2,
    })
    expect(await registrationsOf(org.owner, org.id)).toEqual(before)
    expect(emails.flatMap((email) => sentTo(org.mailer, email))).toEqual([])
  })

  it('still takes edits that keep it in person', async () => {
    const { org, emails } = await withCheckIn()

    const updated = await update(org.owner, org, {
      title: 'Tech Summit 2099',
      startsAt: '2099-05-20T10:00',
      location: { kind: 'in_person', venueName: 'Onassis Stegi', address: 'Syngrou 107, Athens' },
    })

    expect(updated).toMatchObject({
      title: 'Tech Summit 2099',
      location: { kind: 'in_person', venueName: 'Onassis Stegi' },
    })
    expect(org.mailer.sent.flatMap((sent) => sent.to.map((to) => to.email)).sort()).toEqual(
      emails.slice(0, 2).sort(),
    )
  })

  it.each([
    [
      'once its Check-in is undone',
      async ({ org, ticket }: Awaited<ReturnType<typeof withCheckIn>>) => {
        await markCheckedIn(org.owner, ticket.id, null)
        return org
      },
    ],
    [
      "when only another Org's Event has one",
      async ({ org }: Awaited<ReturnType<typeof withCheckIn>>) => {
        const { org: clean } = await withAttendees()
        expect(clean.orgId).not.toBe(org.orgId)
        return clean
      },
    ],
  ])('moves it online %s', async (_, arrange) => {
    const org = await arrange(await withCheckIn())

    const moved = await update(org.owner, org, { location: online })

    expect(moved.location).toEqual(online)
  })

  it.each([
    'owner',
    'admin',
  ] as const)('is cancelled by its %s, its tickets keeping their Check-in', async (caller) => {
    const { org, emails, ticket, checkedInAt } = await withCheckIn()
    const context = { ...(await contextOf(caller, org)), mailer: org.mailer }

    const cancelled = await cancelEvent(context, org, org.current.version)

    expect(cancelled).toMatchObject({ status: 'cancelled', registeredCount: 0, checkedInCount: 0 })
    const rows = await registrationsOf(org.owner, org.id)
    expect(rows.map((row) => row.status)).toEqual(['cancelled', 'cancelled', 'cancelled'])
    expect(rows.find((row) => row.id === ticket.id)?.checkedInAt).toEqual(checkedInAt)
    expect(org.mailer.sent.flatMap((sent) => sent.to.map((to) => to.email)).sort()).toEqual(
      emails.slice(0, 2).sort(),
    )
  })

  it("counts only this Event's active checked-in tickets", async () => {
    const { org } = await withCheckIn()
    const { org: other } = await withAttendees()
    const sibling = await call(
      event.create,
      { orgSlug: org.slug, event: summit },
      { context: org.owner },
    )

    expect(await get(org.owner, org)).toMatchObject({ checkedInCount: 1 })
    expect(await get(org.owner, { slug: org.slug, code: sibling.shortCode })).toMatchObject({
      checkedInCount: 0,
    })
    expect(await get(other.owner, other)).toMatchObject({ checkedInCount: 0 })
    await cancelEvent(org.owner, org, org.current.version)
    expect(await get(org.owner, org)).toMatchObject({ checkedInCount: 0 })
  })
})

describe('the Order a Registration is made through', () => {
  function ordersOf(context: ORPCContext, eventId: string) {
    return context.getDb().select().from(schema.order).where(eq(schema.order.eventId, eventId))
  }

  it('makes one free Order with five Registrations, linking only the first selected ticket', async () => {
    const org = await orgWithPublishedEvent()
    const buyer = await signedInPerson('Ada')
    const email = await emailOf(buyer)
    const person = await personByEmail(buyer.getDb(), email)
    const vip = await addFreeTicketType(org, 3)
    await call(
      event.register,
      {
        code: org.code,
        tickets: [
          { ticketTypeId: vip.id, dates: null, quantity: 3 },
          { ticketTypeId: org.ticketTypeId, dates: null, quantity: 2 },
        ],
      },
      { context: buyer },
    )

    const orders = await ordersOf(org.owner, org.id)
    expect(orders).toMatchObject([{ personId: person?.id, totalCents: 0, status: 'completed' }])
    const rows = await registrationsOf(org.owner, org.id)
    expect(rows).toHaveLength(5)
    for (const row of rows) {
      expect(row).toMatchObject({
        orderId: orders[0]?.id,
        organizationId: org.orgId,
        status: 'active',
      })
    }
    expect(rows.filter((row) => row.personId)).toMatchObject([
      { ticketTypeId: vip.id, personId: person?.id, attendeeName: 'Ada', attendeeEmail: email },
    ])
    const unnamed = rows.filter((row) => row.personId === null)
    expect(unnamed.filter((row) => row.ticketTypeId === vip.id)).toHaveLength(2)
    expect(unnamed.filter((row) => row.ticketTypeId === org.ticketTypeId)).toHaveLength(2)
    for (const row of unnamed)
      expect(row).toMatchObject({ attendeeName: null, attendeeEmail: null })
    expect(await ticketTypesOf(buyer, org.id)).toMatchObject([
      { registeredCount: 2 },
      { registeredCount: 3 },
    ])
  })

  it.each([
    { quantities: [] },
    { quantities: [0] },
    { quantities: [-1] },
    { quantities: [1.5] },
    { quantities: [11] },
    { quantities: [5, 6] },
    { quantities: [1, 1], duplicate: true },
  ])('refuses invalid quantities or repeated Ticket Types ($quantities)', async ({
    quantities,
    duplicate,
  }) => {
    const org = await orgWithPublishedEvent()
    const vip = await addFreeTicketType(org)
    const tickets = quantities.map((quantity, index) => ({
      ticketTypeId: duplicate || index === 0 ? org.ticketTypeId : vip.id,
      dates: null,
      quantity,
    }))
    await expect(
      call(event.register, { code: org.code, tickets }, { context: org.owner }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    expect(await ordersOf(org.owner, org.id)).toHaveLength(0)
  })

  it('refuses the entire Order naming the oversubscribed Ticket Type and its remaining places', async () => {
    const org = await orgWithPublishedEvent()
    const vip = await addFreeTicketType(org, 3)
    const tickets = [
      { ticketTypeId: org.ticketTypeId, dates: null, quantity: 6 },
      { ticketTypeId: vip.id, dates: null, quantity: 4 },
    ]
    await expect(
      call(event.register, { code: org.code, tickets }, { context: org.owner }),
    ).rejects.toMatchObject({
      code: 'SOLD_OUT',
      status: 409,
      defined: true,
      message: expect.stringMatching(/VIP.*3/),
    })
    expect(await ticketTypesOf(org.owner, org.id)).toMatchObject([
      { registeredCount: 0 },
      { registeredCount: 0 },
    ])
    expect(await registrationsOf(org.owner, org.id)).toEqual([])
    expect(await ordersOf(org.owner, org.id)).toEqual([])
    expect(org.mailer.sent).toEqual([])
  })

  it.each<[true | undefined, number[]]>([
    [undefined, []],
    [true, [0]],
  ])('sells ten more on a repeat Order, the first for the Buyer only when they say so (%s)', async (forMe, own) => {
    const org = await orgWithPublishedEvent()
    const buyer = await signedInPerson('Ada')
    const tickets = [{ ticketTypeId: org.ticketTypeId, dates: null, quantity: 10 }]
    const again = () =>
      call(
        event.register,
        { code: org.code, repeat: true, tickets, ...(forMe && { forMe }) },
        { context: buyer },
      )
    await expect(again()).rejects.toMatchObject({ code: 'EVENT_CONFLICT' })
    await register(buyer, org.code)
    const [first] = await registrationsOf(org.owner, org.id)

    await again()

    const more = (await registrationsOf(org.owner, org.id)).filter(({ id }) => id !== first?.id)
    expect(more).toHaveLength(10)
    expect(await ordersOf(org.owner, org.id)).toHaveLength(2)
    expect(more.flatMap((row, index) => (row.personId ? [index] : []))).toEqual(own)
    const email = await emailOf(buyer)
    for (const [index, row] of more.entries()) {
      expect(row).toMatchObject(
        own.includes(index)
          ? { personId: first?.personId, attendeeName: 'Ada', attendeeEmail: email }
          : { personId: null, attendeeName: null, attendeeEmail: null },
      )
    }
  })

  it('is one completed free Order in EUR, holding the Registration at its price of 0', async () => {
    const org = await orgWithPublishedEvent()
    const attendee = await signedInPerson('Attendee')

    await register(attendee, org.code)

    const session = await attendee.getAuth().api.getSession({ headers: attendee.headers })
    const orders = await ordersOf(org.owner, org.id)
    expect(orders).toEqual([
      expect.objectContaining({
        organizationId: org.orgId,
        personId: session?.user.id,
        totalCents: 0,
        currency: 'EUR',
        status: 'completed',
      }),
    ])
    expect(await registrationsOf(org.owner, org.id)).toEqual([
      expect.objectContaining({
        orderId: orders[0]?.id,
        priceCents: 0,
        vatRateBp: 0,
        vatAmountCents: 0,
      }),
    ])
  })

  it('is not left behind when the Person is already registered', async () => {
    const org = await orgWithPublishedEvent()
    const attendee = await signedInPerson('Attendee')
    await register(attendee, org.code)

    await expect(register(attendee, org.code)).rejects.toMatchObject({
      code: 'ALREADY_REGISTERED',
    })

    expect(await ordersOf(org.owner, org.id)).toHaveLength(1)
  })

  it('stays when its Registration is cancelled, and registering again makes a new one', async () => {
    const org = await orgWithPublishedEvent()
    const attendee = await signedInPerson('Attendee')
    await register(attendee, org.code)
    const [first] = await ordersOf(org.owner, org.id)

    await cancelOwnTicket(attendee, org.code)

    expect(await ordersOf(org.owner, org.id)).toEqual([first])

    await register(attendee, org.code)

    const orders = await ordersOf(org.owner, org.id)
    expect(orders).toHaveLength(2)
    const second = orders.find((order) => order.id !== first?.id)
    expect(second).toMatchObject({ status: 'completed', totalCents: 0 })
    expect(await registrationsOf(org.owner, org.id)).toContainEqual(
      expect.objectContaining({ status: 'active', orderId: second?.id }),
    )
  })

  it("belongs to its Event's Org, which another Org can't read or cancel through", async () => {
    const org = await orgWithPublishedEvent()
    const other = await orgWithPublishedEvent()
    const ada = await signedInPerson('Ada')
    await register(ada, org.code)
    await register(ada, other.code)
    const [registration] = await registrationsOf(org.owner, org.id)
    if (!registration) throw new Error('Not registered')

    const asOther = { slug: other.slug, code: org.code }
    await expect(
      call(
        event.listRegistrations,
        { orgSlug: asOther.slug, code: asOther.code },
        { context: other.owner },
      ),
    ).resolves.toEqual({ items: [], nextCursor: null, needsRefundCount: 0 })
    await expect(
      call(
        event.cancelAttendeeRegistration,
        { orgSlug: asOther.slug, code: asOther.code, registrationId: registration.id },
        { context: other.owner },
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })

    const orders = await ordersOf(org.owner, org.id)
    expect(orders).toEqual([
      expect.objectContaining({ id: registration.orderId, organizationId: org.orgId }),
    ])
    expect(await ordersOf(other.owner, other.id)).toEqual([
      expect.objectContaining({ organizationId: other.orgId }),
    ])
    expect(await registrationsOf(org.owner, org.id)).toMatchObject([{ status: 'active' }])
  })
})
