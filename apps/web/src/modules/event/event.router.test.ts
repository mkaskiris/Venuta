import { call } from '@orpc/server'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EventFormInput } from '#/modules/event/event-input'
import type { ORPCContext } from '#/orpc/procedures'
import {
  createTestAuth,
  ownedOrg,
  signedInMember,
  signedInPerson,
  testContext,
} from '#/testing/auth'
import { event } from './event.router'

const summit: EventFormInput = {
  title: 'Tech Summit',
  description: 'Talks and workshops.',
  startsAt: '2026-07-01T10:00',
  endsAt: '2026-07-01T18:00',
  timeZone: 'Europe/Athens',
  location: { kind: 'in_person', venueName: 'Megaron', address: 'Vasilissis Sofias, Athens' },
  capacity: 200,
}

/** Each caller and the error they get; only staff differ between reading and changing. */
function refusals(forStaff: 'FORBIDDEN' | null) {
  return [
    ['owner', null],
    ['admin', null],
    ['staff', forStaff],
    ['non-Member', 'NOT_FOUND'],
    ['signed out', 'UNAUTHORIZED'],
  ] as const
}

type Caller = ReturnType<typeof refusals>[number][0]

/** The context of someone with `caller`'s relation to the Org. */
async function contextOf(caller: Caller, org: Awaited<ReturnType<typeof ownedOrg>>) {
  switch (caller) {
    case 'owner':
      return org.owner
    case 'admin':
    case 'staff':
      return signedInMember(org.orgId, caller)
    case 'non-Member':
      return signedInPerson('Stranger')
    case 'signed out':
      return testContext(createTestAuth())
  }
}

/** An Org with one Event, created by its owner. */
async function orgWithEvent(input: Partial<EventFormInput> = {}) {
  const org = await ownedOrg()
  const created = await call(
    event.create,
    { orgSlug: org.slug, event: { ...summit, ...input } },
    { context: org.owner },
  )
  return { ...org, created }
}

function ticketTypesOf(context: ORPCContext, eventId: string) {
  return context
    .getDb()
    .select()
    .from(schema.ticketType)
    .where(eq(schema.ticketType.eventId, eventId))
}

function eventsOfOrg(context: ORPCContext, orgId: string) {
  return context.getDb().select().from(schema.event).where(eq(schema.event.organizationId, orgId))
}

describe('event.create', () => {
  it('creates a Draft Event, its times read in its time zone, with a short-code slug', async () => {
    const { created } = await orgWithEvent()

    expect(created).toEqual({
      id: expect.any(String),
      title: 'Tech Summit',
      description: 'Talks and workshops.',
      startsAt: new Date('2026-07-01T07:00:00Z'),
      endsAt: new Date('2026-07-01T15:00:00Z'),
      timeZone: 'Europe/Athens',
      status: 'draft',
      location: { kind: 'in_person', venueName: 'Megaron', address: 'Vasilissis Sofias, Athens' },
      capacity: 200,
      shortCode: expect.stringMatching(/^[a-z2-9]{8}$/),
      slug: `tech-summit-${created.shortCode}`,
    })
  })

  it.each([
    [200, 200],
    [null, null],
  ])('gives it one free "General admission" Ticket Type with capacity %s', async (capacity, stored) => {
    const { owner, orgId, created } = await orgWithEvent({ capacity })

    expect(await ticketTypesOf(owner, created.id)).toEqual([
      expect.objectContaining({
        organizationId: orgId,
        name: 'General admission',
        priceCents: 0,
        capacity: stored,
      }),
    ])
  })

  it('creates an online Event', async () => {
    const location = { kind: 'online', url: 'https://meet.example.com/summit' } as const

    const { created } = await orgWithEvent({ location })

    expect(created.location).toEqual(location)
  })

  it.each<[string, Partial<Record<keyof EventFormInput, unknown>>]>([
    ['an end before the start', { endsAt: '2026-07-01T09:00' }],
    ['an end equal to the start', { endsAt: summit.startsAt }],
    ['a date that does not exist', { startsAt: '2026-02-30T10:00' }],
    ['a start in year 0', { startsAt: '0000-01-01T10:00' }],
    ['an end in year 10000 in UTC', { endsAt: '9999-12-31T23:00', timeZone: 'America/New_York' }],
    ['an unknown time zone', { timeZone: 'Mars/Olympus_Mons' }],
    ['a venue and a join link', { location: { ...summit.location, url: 'https://x.example' } }],
    ['no location', { location: { kind: 'online' } }],
  ])('rejects %s and creates nothing', async (_, change) => {
    const { owner, orgId, slug } = await ownedOrg()

    await expect(
      call(
        event.create,
        // Invalid on purpose: the procedure must refuse what the type would.
        { orgSlug: slug, event: { ...summit, ...change } as EventFormInput },
        { context: owner },
      ),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    expect(await eventsOfOrg(owner, orgId)).toEqual([])
  })

  describe('when the short code is taken', () => {
    /**
     * Fills each next random buffer with one byte, so each next short code
     * repeats one letter of its alphabet: 0 reads as "aaaaaaaa", 1 as "bbbbbbbb".
     */
    function nextRandomBytes(...bytes: number[]) {
      const random = vi.spyOn(crypto, 'getRandomValues')
      for (const byte of bytes) {
        random.mockImplementationOnce((array) => {
          if (array) new Uint8Array(array.buffer, array.byteOffset, array.byteLength).fill(byte)
          return array
        })
      }
    }

    afterEach(() => {
      vi.restoreAllMocks()
    })

    it("retries with a new one, even when another Org's Event holds it", async () => {
      const other = await ownedOrg()
      const { owner, slug } = await ownedOrg()
      nextRandomBytes(0)
      const taken = await call(
        event.create,
        { orgSlug: other.slug, event: summit },
        { context: other.owner },
      )

      nextRandomBytes(0, 1)
      const created = await call(event.create, { orgSlug: slug, event: summit }, { context: owner })

      expect(taken.shortCode).toBe('aaaaaaaa')
      expect(created.shortCode).toBe('bbbbbbbb')
    })

    it('gives up after 5 tries and creates nothing', async () => {
      const other = await ownedOrg()
      const { owner, orgId, slug } = await ownedOrg()
      nextRandomBytes(2)
      await call(event.create, { orgSlug: other.slug, event: summit }, { context: other.owner })

      nextRandomBytes(2, 2, 2, 2, 2, 3)
      const created = call(event.create, { orgSlug: slug, event: summit }, { context: owner })

      await expect(created).rejects.toThrow('No free Event short code after 5 tries')
      expect(await eventsOfOrg(owner, orgId)).toEqual([])
    })
  })

  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const org = await ownedOrg()
    const context = await contextOf(caller, org)

    const created = call(event.create, { orgSlug: org.slug, event: summit }, { context })

    if (refusal) await expect(created).rejects.toMatchObject({ code: refusal })
    else await expect(created).resolves.toMatchObject({ title: 'Tech Summit' })
    expect(await eventsOfOrg(org.owner, org.orgId)).toHaveLength(refusal ? 0 : 1)
  })
})

describe('event.update', () => {
  const changed = {
    ...summit,
    title: 'Tech Summit 2026',
    startsAt: '2026-10-25T03:30',
    endsAt: '2026-10-25T12:00',
    location: { kind: 'online', url: 'https://meet.example.com/summit' },
    capacity: 50,
  } as const

  it('changes the Event and its capacity, keeping its short code', async () => {
    const { owner, slug, created } = await orgWithEvent()

    const updated = await call(
      event.update,
      { orgSlug: slug, code: created.shortCode, event: changed },
      { context: owner },
    )

    expect(updated).toMatchObject({
      title: 'Tech Summit 2026',
      // 03:30 happens twice that night in Athens; the first is still summer time.
      startsAt: new Date('2026-10-25T00:30:00Z'),
      endsAt: new Date('2026-10-25T10:00:00Z'),
      location: changed.location,
      capacity: 50,
      shortCode: created.shortCode,
      slug: `tech-summit-2026-${created.shortCode}`,
    })
    expect(
      await call(event.get, { orgSlug: slug, code: created.shortCode }, { context: owner }),
    ).toEqual(updated)
    expect(await ticketTypesOf(owner, created.id)).toMatchObject([{ capacity: 50 }])
  })

  it('removes the capacity', async () => {
    const { owner, slug, created } = await orgWithEvent()

    await call(
      event.update,
      { orgSlug: slug, code: created.shortCode, event: { ...summit, capacity: null } },
      { context: owner },
    )

    expect(await ticketTypesOf(owner, created.id)).toMatchObject([{ capacity: null }])
  })

  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithEvent()
    const context = await contextOf(caller, org)

    const updated = call(
      event.update,
      { orgSlug: org.slug, code: org.created.shortCode, event: changed },
      { context },
    )

    if (refusal) await expect(updated).rejects.toMatchObject({ code: refusal })
    else await expect(updated).resolves.toMatchObject({ title: changed.title })
    const [stored] = await eventsOfOrg(org.owner, org.orgId)
    expect(stored?.title).toBe(refusal ? summit.title : changed.title)
  })

  it("can't change another Org's Event, even as that Org's owner by its code", async () => {
    const acme = await orgWithEvent()
    const other = await ownedOrg()

    await expect(
      call(
        event.update,
        { orgSlug: other.slug, code: acme.created.shortCode, event: changed },
        { context: other.owner },
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    const [stored] = await eventsOfOrg(acme.owner, acme.orgId)
    expect(stored?.title).toBe(summit.title)
  })
})

describe('event.get', () => {
  it.each(refusals(null))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithEvent()
    const context = await contextOf(caller, org)

    const got = call(event.get, { orgSlug: org.slug, code: org.created.shortCode }, { context })

    if (refusal) await expect(got).rejects.toMatchObject({ code: refusal })
    else await expect(got).resolves.toEqual(org.created)
  })

  it.each([
    ['an unknown code', async () => ({ ...(await ownedOrg()), code: 'abcdefgh' })],
    [
      "another Org's code",
      async () => ({ ...(await ownedOrg()), code: (await orgWithEvent()).created.shortCode }),
    ],
  ])('answers NOT_FOUND for %s', async (_, arrange) => {
    const { owner, slug, code } = await arrange()

    await expect(
      call(event.get, { orgSlug: slug, code }, { context: owner }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})

describe('event.listOfOrg', () => {
  it('pages through the Events, latest start first', async () => {
    const { owner, slug } = await ownedOrg()
    for (const day of ['01', '03', '02']) {
      await call(
        event.create,
        {
          orgSlug: slug,
          event: {
            ...summit,
            title: `Day ${day}`,
            startsAt: `2026-07-${day}T10:00`,
            endsAt: `2026-07-${day}T18:00`,
          },
        },
        { context: owner },
      )
    }

    const first = await call(event.listOfOrg, { orgSlug: slug, limit: 2 }, { context: owner })
    const second = await call(
      event.listOfOrg,
      { orgSlug: slug, limit: 2, cursor: first.nextCursor ?? undefined },
      { context: owner },
    )

    expect(first.items.map((item) => item.title)).toEqual(['Day 03', 'Day 02'])
    expect(second.items.map((item) => item.title)).toEqual(['Day 01'])
    expect(second.nextCursor).toBeNull()
    expect(first.items[0]).toEqual({
      id: expect.any(String),
      title: 'Day 03',
      startsAt: new Date('2026-07-03T07:00:00Z'),
      endsAt: new Date('2026-07-03T15:00:00Z'),
      timeZone: 'Europe/Athens',
      status: 'draft',
      shortCode: expect.any(String),
      slug: expect.stringMatching(/^day-03-[a-z2-9]{8}$/),
    })
  })

  it("never lists another Org's Events, even with their cursor", async () => {
    const acme = await orgWithEvent({ title: 'Acme Summit' })
    const other = await orgWithEvent({ title: 'Other Summit' })

    const page = await call(event.listOfOrg, { orgSlug: acme.slug }, { context: acme.owner })
    const withTheirCursor = await call(
      event.listOfOrg,
      { orgSlug: acme.slug, cursor: other.created.id },
      { context: acme.owner },
    )

    expect(page.items.map((item) => item.title)).toEqual(['Acme Summit'])
    expect(withTheirCursor.items).toEqual([])
  })

  it.each(refusals(null))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithEvent()
    const context = await contextOf(caller, org)

    const listed = call(event.listOfOrg, { orgSlug: org.slug }, { context })

    if (refusal) await expect(listed).rejects.toMatchObject({ code: refusal })
    else await expect(listed).resolves.toMatchObject({ items: [{ title: summit.title }] })
  })
})

describe('the event table', () => {
  it.each([
    ['a venue and a join link', { onlineUrl: 'https://meet.example.com' }],
    ['a venue name without an address', { venueAddress: null }],
    ['an end before the start', { endsAt: new Date('2026-07-01T06:00:00Z') }],
  ])('refuses %s', async (_, change) => {
    const { owner, orgId } = await ownedOrg()

    await expect(
      owner
        .getDb()
        .insert(schema.event)
        .values({
          id: crypto.randomUUID(),
          organizationId: orgId,
          title: 'Tech Summit',
          startsAt: new Date('2026-07-01T07:00:00Z'),
          endsAt: new Date('2026-07-01T15:00:00Z'),
          timeZone: 'Europe/Athens',
          venueName: 'Megaron',
          venueAddress: 'Athens',
          shortCode: 'abcdefgh',
          ...change,
        }),
    ).rejects.toMatchObject({ cause: { code: '23514' } })
  })
})
