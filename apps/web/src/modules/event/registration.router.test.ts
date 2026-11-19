import { call } from '@orpc/server'
import { InMemoryMailer } from '@venuta/core/testing'
import { schema } from '@venuta/db'
import { and, eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EventFormInput } from '#/modules/event/event-input'
import type { ORPCContext } from '#/orpc/procedures'
import {
  createTestAuth,
  emailOf,
  ownedOrg,
  sentTo,
  signedInPerson,
  testContext,
} from '#/testing/auth'
import { event } from './event.router'

const joinLink = 'https://meet.example.com/summit'

const summit: EventFormInput = {
  title: 'Tech Summit',
  description: 'Talks and workshops.',
  startsAt: '2099-05-20T09:00',
  endsAt: '2099-05-20T17:00',
  timeZone: 'Europe/Athens',
  location: { kind: 'in_person', venueName: 'Megaron', address: 'Vasilissis Sofias, Athens' },
  capacity: null,
}

/** Times that have passed: an Event at them has started and ended. */
const past = { startsAt: '2020-05-20T09:00', endsAt: '2020-05-20T17:00' }

/** An Org with one Event, Published unless `draft`. */
async function orgWithEvent(input: Partial<EventFormInput> = {}, { draft = false } = {}) {
  const org = await ownedOrg()
  const created = await call(
    event.create,
    { orgSlug: org.slug, event: { ...summit, ...input } },
    { context: org.owner },
  )
  const current = draft
    ? created
    : await call(
        event.changeStatus,
        {
          orgSlug: org.slug,
          code: created.shortCode,
          version: created.version,
          status: 'published',
        },
        { context: org.owner },
      )
  return { ...org, code: created.shortCode, id: created.id, eventSlug: created.slug, current }
}

function register(context: ORPCContext, code: string) {
  return call(event.register, { code }, { context })
}

function cancelRegistration(context: ORPCContext, code: string) {
  return call(event.cancelRegistration, { code }, { context })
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
}

async function registeredCountOf(context: ORPCContext, eventId: string) {
  const [ticket] = await context
    .getDb()
    .select({ count: schema.ticketType.registeredCount })
    .from(schema.ticketType)
    .where(eq(schema.ticketType.eventId, eventId))
  return ticket?.count
}

/** Moves the Event's times, as no procedure on a Published Event with Registrations may. */
function moveEvent(context: ORPCContext, eventId: string, times: { startsAt: Date; endsAt: Date }) {
  return context.getDb().update(schema.event).set(times).where(eq(schema.event.id, eventId))
}

function ticketTypesOfEvent(context: ORPCContext, eventId: string) {
  return context
    .getDb()
    .select()
    .from(schema.ticketType)
    .where(eq(schema.ticketType.eventId, eventId))
    .orderBy(schema.ticketType.createdAt)
}

function signedOut() {
  return testContext(createTestAuth())
}

describe('event.register', () => {
  it('registers a signed-in Person on the Event’s Ticket Type, and the page shows it', async () => {
    const org = await orgWithEvent()
    const attendee = await signedInPerson('Attendee')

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
        status: 'active',
      }),
    ])
    expect(ticket?.registeredCount).toBe(1)
    expect((await viewOf(attendee, org.code)).viewer).toEqual({
      member: false,
      registered: true,
      joinLink: null,
    })
  })

  it('registers a Member of the host Org', async () => {
    const org = await orgWithEvent()

    await register(org.owner, org.code)

    expect((await viewOf(org.owner, org.code)).viewer).toMatchObject({ registered: true })
  })

  it.each([
    ['a Draft Event', 'REGISTRATION_CLOSED', () => orgWithEvent({}, { draft: true })],
    ['an Event that has started', 'REGISTRATION_CLOSED', () => orgWithEvent(past)],
    [
      'a Cancelled Event',
      'REGISTRATION_CLOSED',
      async () => {
        const org = await orgWithEvent()
        await org.owner
          .getDb()
          .update(schema.event)
          .set({ status: 'cancelled' })
          .where(eq(schema.event.id, org.id))
        return org
      },
    ],
    [
      'a full Event',
      'SOLD_OUT',
      async () => {
        const org = await orgWithEvent({ capacity: 1 })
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
    const org = await orgWithEvent({ capacity })
    const attendee = await signedInPerson('Attendee')
    await register(attendee, org.code)

    await expect(register(attendee, org.code)).rejects.toMatchObject({
      code: 'ALREADY_REGISTERED',
    })
    expect(await registeredCountOf(org.owner, org.id)).toBe(1)
  })

  it('takes the place on one Ticket Type when the Event has two', async () => {
    const org = await orgWithEvent()
    const [first] = await ticketTypesOfEvent(org.owner, org.id)
    await org.owner
      .getDb()
      .insert(schema.ticketType)
      .values({
        id: crypto.randomUUID(),
        organizationId: org.orgId,
        eventId: org.id,
        name: 'VIP',
        createdAt: new Date(Date.now() + 60_000),
      })

    await register(await signedInPerson('Attendee'), org.code)

    const counts = (await ticketTypesOfEvent(org.owner, org.id)).map((ticket) => [
      ticket.id === first?.id,
      ticket.registeredCount,
    ])
    expect(counts.sort()).toEqual([
      [false, 0],
      [true, 1],
    ])
  })

  it('gives the last place to exactly one of two Persons registering at once', async () => {
    const org = await orgWithEvent({ capacity: 1 })
    const [ada, bob] = await Promise.all([signedInPerson('Ada'), signedInPerson('Bob')])

    const results = await Promise.allSettled([register(ada, org.code), register(bob, org.code)])

    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({
      reason: { code: 'SOLD_OUT' },
    })
    expect(await registeredCountOf(org.owner, org.id)).toBe(1)
    expect(await registrationsOf(org.owner, org.id)).toHaveLength(1)
  })

  it('counts a Person registering twice at once only once', async () => {
    const org = await orgWithEvent()
    const attendee = await signedInPerson('Attendee')

    const results = await Promise.allSettled([
      register(attendee, org.code),
      register(attendee, org.code),
    ])

    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(await registeredCountOf(org.owner, org.id)).toBe(1)
  })

  it.each([
    ['an unknown code', 'abcdefgh', 'NOT_FOUND', signedInPerson],
    ['a signed-out visitor', null, 'UNAUTHORIZED', signedOut],
  ] as const)('refuses %s with %s', async (_, code, refusal, caller) => {
    const org = await orgWithEvent()

    await expect(register(await caller('Attendee'), code ?? org.code)).rejects.toMatchObject({
      code: refusal,
    })
  })

  describe('the confirmation email', () => {
    afterEach(() => {
      vi.restoreAllMocks()
    })

    it('goes to the attendee with an .ics file and, for an online Event, the join link', async () => {
      const org = await orgWithEvent({ location: { kind: 'online', url: joinLink } })
      const mailer = new InMemoryMailer()
      const attendee = { ...(await signedInPerson('Attendee')), mailer }
      const email = await emailOf(attendee)

      await register(attendee, org.code)

      expect(mailer.sent).toHaveLength(1)
      const [sent] = sentTo(mailer, email)
      expect(sent?.subject).toBe("You're registered for Tech Summit")
      expect(sent?.text).toContain(joinLink)
      expect(sent?.html).toContain(joinLink)
      expect(sent?.text).toContain(`http://localhost:3000/events/${org.eventSlug}`)
      expect(sent?.attachments).toEqual([
        {
          filename: `${org.eventSlug}.ics`,
          contentType: 'text/calendar',
          content: expect.any(String),
        },
      ])
      const ics = sent?.attachments?.[0]?.content.replaceAll('\r\n ', '')
      expect(ics).toContain('SUMMARY:Tech Summit')
      expect(ics).toContain('DTSTART:20990520T060000Z')
      expect(ics).toContain(`LOCATION:${joinLink}`)
      expect(ics).toContain(`URL:http://localhost:3000/events/${org.eventSlug}`)
    })

    it('gives an in-person Event’s venue and no join link', async () => {
      const org = await orgWithEvent()
      const mailer = new InMemoryMailer()
      const attendee = { ...(await signedInPerson('Attendee')), mailer }

      await register(attendee, org.code)

      const ics = mailer.sent[0]?.attachments?.[0]?.content.replaceAll('\r\n ', '')
      expect(mailer.sent[0]?.text).toContain('Megaron')
      expect(ics).toContain('LOCATION:Megaron\\, Vasilissis Sofias\\, Athens')
    })

    it('keeps the Registration and logs when the email fails', async () => {
      const org = await orgWithEvent()
      const failure = new Error('Mailpit is down')
      const mailer = { send: () => Promise.reject(failure) }
      const attendee = { ...(await signedInPerson('Attendee')), mailer }
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})

      await register(attendee, org.code)

      expect(await registrationsOf(org.owner, org.id)).toMatchObject([{ status: 'active' }])
      expect(log).toHaveBeenCalledWith(expect.stringContaining(org.code), failure)
    })

    it('is not sent when registering is refused or a Registration is cancelled', async () => {
      const org = await orgWithEvent()
      const mailer = new InMemoryMailer()
      const attendee = { ...(await signedInPerson('Attendee')), mailer }
      await register(attendee, org.code)
      mailer.clear()

      await expect(register(attendee, org.code)).rejects.toThrow()
      await cancelRegistration(attendee, org.code)

      expect(mailer.sent).toEqual([])
    })
  })
})

describe('event.cancelRegistration', () => {
  it('cancels, frees the place and lets the Person register again on the same row', async () => {
    const org = await orgWithEvent({ capacity: 1 })
    const attendee = await signedInPerson('Attendee')
    await register(attendee, org.code)
    const [first] = await registrationsOf(org.owner, org.id)

    await cancelRegistration(attendee, org.code)

    expect(await registrationsOf(org.owner, org.id)).toMatchObject([{ status: 'cancelled' }])
    expect(await registeredCountOf(org.owner, org.id)).toBe(0)
    expect((await viewOf(attendee, org.code)).viewer).toMatchObject({ registered: false })

    await register(attendee, org.code)

    expect(await registrationsOf(org.owner, org.id)).toEqual([
      expect.objectContaining({ id: first?.id, status: 'active' }),
    ])
    expect(await registeredCountOf(org.owner, org.id)).toBe(1)
  })

  it('lets someone else take a cancelled place', async () => {
    const org = await orgWithEvent({ capacity: 1 })
    const first = await signedInPerson('First')
    await register(first, org.code)
    await cancelRegistration(first, org.code)

    await register(await signedInPerson('Second'), org.code)

    expect(await registeredCountOf(org.owner, org.id)).toBe(1)
  })

  it('refuses once the Event has started, with REGISTRATION_CLOSED', async () => {
    const org = await orgWithEvent()
    const attendee = await signedInPerson('Attendee')
    await register(attendee, org.code)
    await moveEvent(org.owner, org.id, {
      startsAt: new Date(Date.now() - 60_000),
      endsAt: new Date(Date.now() + 3_600_000),
    })

    await expect(cancelRegistration(attendee, org.code)).rejects.toMatchObject({
      code: 'REGISTRATION_CLOSED',
      defined: true,
    })
    expect(await registrationsOf(org.owner, org.id)).toMatchObject([{ status: 'active' }])
    expect(await registeredCountOf(org.owner, org.id)).toBe(1)
  })

  it.each([
    ['who never registered', async () => {}],
    [
      'who already cancelled',
      async (attendee: ORPCContext, code: string) => {
        await register(attendee, code)
        await cancelRegistration(attendee, code)
      },
    ],
  ])('answers NOT_FOUND to a Person %s, changing nothing', async (_, arrange) => {
    const org = await orgWithEvent()
    const attendee = await signedInPerson('Attendee')
    await arrange(attendee, org.code)

    await expect(cancelRegistration(attendee, org.code)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
    expect(await registeredCountOf(org.owner, org.id)).toBe(0)
  })

  it("can't cancel someone else's Registration", async () => {
    const org = await orgWithEvent()
    await register(await signedInPerson('Attendee'), org.code)

    await expect(cancelRegistration(org.owner, org.code)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
    expect(await registeredCountOf(org.owner, org.id)).toBe(1)
  })
})

describe('event.getPublished for an attendee', () => {
  it('gives the join link to a registered attendee, and takes it back when they cancel', async () => {
    const org = await orgWithEvent({ location: { kind: 'online', url: joinLink } })
    const attendee = await signedInPerson('Attendee')
    const other = await signedInPerson('Other')
    await register(attendee, org.code)

    expect((await viewOf(attendee, org.code)).viewer).toEqual({
      member: false,
      registered: true,
      joinLink,
    })
    expect((await viewOf(other, org.code)).viewer).toEqual({
      member: false,
      registered: false,
      joinLink: null,
    })

    await cancelRegistration(attendee, org.code)

    expect((await viewOf(attendee, org.code)).viewer?.joinLink).toBeNull()
  })

  it('shows a full Event as sold out until a place is freed', async () => {
    const org = await orgWithEvent({ capacity: 1 })
    const attendee = await signedInPerson('Attendee')
    expect((await viewOf(signedOut(), org.code)).event.soldOut).toBe(false)

    await register(attendee, org.code)
    expect((await viewOf(signedOut(), org.code)).event.soldOut).toBe(true)

    await cancelRegistration(attendee, org.code)
    expect((await viewOf(signedOut(), org.code)).event.soldOut).toBe(false)
  })
})

describe('event.listMine', () => {
  it("lists the Person's active Registrations for Events that haven't ended, soonest first, across Orgs", async () => {
    const attendee = await signedInPerson('Attendee')
    const later = await orgWithEvent({
      title: 'Later',
      startsAt: '2099-06-01T09:00',
      endsAt: '2099-06-01T17:00',
    })
    const sooner = await orgWithEvent({ title: 'Sooner' })
    const cancelled = await orgWithEvent({ title: 'Cancelled Registration' })
    const ended = await orgWithEvent({ title: 'Ended' })
    const eventCancelled = await orgWithEvent({ title: 'Cancelled Event' })
    const notRegistered = await orgWithEvent({ title: 'Not registered' })
    for (const org of [later, sooner, cancelled, ended, eventCancelled]) {
      await register(attendee, org.code)
    }
    await cancelRegistration(attendee, cancelled.code)
    await moveEvent(ended.owner, ended.id, {
      startsAt: new Date('2020-05-20T06:00:00Z'),
      endsAt: new Date('2020-05-20T14:00:00Z'),
    })
    await eventCancelled.owner
      .getDb()
      .update(schema.event)
      .set({ status: 'cancelled' })
      .where(eq(schema.event.id, eventCancelled.id))
    await register(await signedInPerson('Someone else'), notRegistered.code)

    const mine = await call(event.listMine, undefined, { context: attendee })

    expect(mine).toEqual([
      {
        title: 'Sooner',
        startsAt: new Date('2099-05-20T06:00:00Z'),
        endsAt: new Date('2099-05-20T14:00:00Z'),
        timeZone: 'Europe/Athens',
        shortCode: sooner.code,
        slug: sooner.eventSlug,
      },
      expect.objectContaining({ title: 'Later', slug: later.eventSlug }),
    ])
  })

  it("shows no Org, not even the host, its attendees' Registrations", async () => {
    const org = await orgWithEvent()
    const other = await ownedOrg()
    await register(await signedInPerson('Attendee'), org.code)

    for (const context of [org.owner, other.owner]) {
      expect(await call(event.listMine, undefined, { context })).toEqual([])
    }
  })

  it('refuses a signed-out visitor', async () => {
    await expect(call(event.listMine, undefined, { context: signedOut() })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    })
  })
})

describe('event.changeStatus with Registrations', () => {
  it('refuses to move a Published Event with active Registrations to Draft, until they cancel', async () => {
    const org = await orgWithEvent()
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

    await cancelRegistration(attendee, org.code)

    await expect(toDraft()).resolves.toMatchObject({ status: 'draft' })
  })
})
