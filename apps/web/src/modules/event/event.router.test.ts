import { call } from '@orpc/server'
import { notConfiguredPayments } from '@venuta/core'
import { currencies } from '@venuta/core/rules'
import { images } from '@venuta/core/testing'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EventFormInput } from '#/modules/event/event-input'
import { org as orgRouter } from '#/modules/organization/org.router'
import { paymentAccount } from '#/modules/organization/payment-account.router'
import type { ORPCContext } from '#/orpc/procedures'
import {
  contextOf,
  createTestAuth,
  ownedOrg,
  refusals,
  signedInMember,
  signedInPerson,
  testContext,
} from '#/testing/auth'
import {
  alwaysOnSale,
  buy,
  cancelEvent,
  cancelOwnTicket,
  moveEvent,
  orgWithEvent,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  past,
  publish,
  register,
  running as runningTimes,
  ticketTypesOf,
  versionOf,
  wholeEvent,
} from '#/testing/event'
import { connectStripe, join } from '#/testing/organization'
import { event } from './event.router'

const summit: EventFormInput = {
  title: 'Tech Summit',
  category: 'Conference',
  description: 'Talks and workshops.',
  startsAt: '2099-07-01T10:00',
  endsAt: '2099-07-01T18:00',
  timeZone: 'Europe/Athens',
  location: { kind: 'in_person', venueName: 'Megaron', address: 'Vasilissis Sofias, Athens' },
  currency: 'EUR',
}

function eventsOfOrg(context: ORPCContext, orgId: string) {
  return context.getDb().select().from(schema.event).where(eq(schema.event.organizationId, orgId))
}

describe('event.create', () => {
  it('creates a Draft Event, its times read in its time zone, with a short-code slug', async () => {
    const { created } = await orgWithEvent(summit)

    expect(created).toEqual({
      id: expect.any(String),
      title: 'Tech Summit',
      coverUrl: null,
      bannerUrl: null,
      category: 'Conference',
      description: 'Talks and workshops.',
      startsAt: new Date('2099-07-01T07:00:00Z'),
      endsAt: new Date('2099-07-01T15:00:00Z'),
      timeZone: 'Europe/Athens',
      status: 'draft',
      location: { kind: 'in_person', venueName: 'Megaron', address: 'Vasilissis Sofias, Athens' },
      currency: 'EUR',
      namedTickets: false,
      agendaPublishedAt: null,
      detailsCloseDaysBefore: null,
      capacity: null,
      registeredCount: 0,
      hasOrders: false,
      hasPaidOrders: false,
      checkedInCount: 0,
      shortCode: expect.stringMatching(/^[a-z2-9]{8}$/),
      slug: `tech-summit-${created.shortCode}`,
      version: 0,
    })
  })

  it('gives it one free "General admission" Ticket Type at 0% VAT with no limit', async () => {
    const { owner, orgId, created } = await orgWithEvent(summit)

    expect(await ticketTypesOf(owner, created.id)).toEqual([
      expect.objectContaining({
        organizationId: orgId,
        name: 'General admission',
        priceCents: 0,
        vatRateBp: 0,
        capacity: null,
      }),
    ])
  })

  it.each(
    currencies,
  )("creates it in the currency it names, %s, whatever the Stripe account's", async (currency) => {
    const org = await ownedOrg()
    await connectStripe(org, { defaultCurrency: 'gbp' })

    const created = await call(
      event.create,
      { orgSlug: org.slug, event: { ...summit, currency } },
      { context: org.owner },
    )

    expect(created.currency).toBe(currency)
  })

  it('creates it when Stripe is not configured', async () => {
    const org = await ownedOrg()

    const created = await call(
      event.create,
      { orgSlug: org.slug, event: { ...summit, currency: 'GBP' } },
      { context: { ...org.owner, payments: notConfiguredPayments } },
    )

    expect(created.currency).toBe('GBP')
  })

  it('creates an Event that has started', async () => {
    const { created } = await orgWithEvent({ ...summit, startsAt: '2020-05-20T09:00' })

    expect(created.startsAt).toEqual(new Date('2020-05-20T06:00:00Z'))
  })

  it('creates an online Event', async () => {
    const location = { kind: 'online', url: 'https://meet.example.com/summit' } as const

    const { created } = await orgWithEvent({ ...summit, location })

    expect(created.location).toEqual(location)
  })

  it.each<[string, Partial<Record<keyof EventFormInput, unknown>>]>([
    ['an end before the start', { endsAt: '2099-07-01T09:00' }],
    ['an end equal to the start', { endsAt: summit.startsAt }],
    ['an end that has passed', { startsAt: '2020-05-20T09:00', endsAt: '2020-05-20T17:00' }],
    ['a date that does not exist', { startsAt: '2026-02-30T10:00' }],
    ['a start in year 0', { startsAt: '0000-01-01T10:00' }],
    ['an end in year 10000 in UTC', { endsAt: '9999-12-31T23:00', timeZone: 'America/New_York' }],
    ['an unknown time zone', { timeZone: 'Mars/Olympus_Mons' }],
    ['a venue and a join link', { location: { ...summit.location, url: 'https://x.example' } }],
    ['no location', { location: { kind: 'online' } }],
    ['no currency', { currency: undefined }],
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
    startsAt: '2099-10-25T03:30',
    endsAt: '2099-10-25T12:00',
    location: { kind: 'online', url: 'https://meet.example.com/summit' },
    currency: 'GBP',
    namedTickets: true,
  } as const

  it('changes the Event and its currency, keeping its short code', async () => {
    const { owner, slug, created } = await orgWithEvent(summit)

    const updated = await call(
      event.update,
      { orgSlug: slug, code: created.shortCode, version: created.version, event: changed },
      { context: owner },
    )

    expect(updated).toMatchObject({
      title: 'Tech Summit 2026',
      // 03:30 happens twice that night in Athens; the first is still summer time.
      startsAt: new Date('2099-10-25T00:30:00Z'),
      endsAt: new Date('2099-10-25T10:00:00Z'),
      location: changed.location,
      currency: 'GBP',
      shortCode: created.shortCode,
      slug: `tech-summit-2026-${created.shortCode}`,
      version: 1,
    })
    expect(
      await call(event.get, { orgSlug: slug, code: created.shortCode }, { context: owner }),
    ).toEqual(updated)
  })

  it.each([
    ['an active Registration', false],
    ['a Registration since cancelled', true],
  ])('refuses a new currency once it has an Order, from %s, with CURRENCY_LOCKED', async (_, cancelled) => {
    const org = await orgWithPublishedEvent()
    const attendee = await signedInPerson('Ada')
    await register(attendee, org.code)
    if (cancelled) await cancelOwnTicket(attendee, org.code)
    const version = await versionOf(org)
    const edit = (currency: 'EUR' | 'GBP') =>
      call(
        event.update,
        { orgSlug: org.slug, code: org.code, version, event: { ...summit, currency } },
        { context: org.owner },
      )

    await expect(edit('GBP')).rejects.toMatchObject({ code: 'CURRENCY_LOCKED', defined: true })
    await expect(edit('EUR')).resolves.toMatchObject({ currency: 'EUR', hasOrders: true })
  })

  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithEvent(summit)
    const context = await contextOf(caller, org)

    const updated = call(
      event.update,
      {
        orgSlug: org.slug,
        code: org.created.shortCode,
        version: org.created.version,
        event: changed,
      },
      { context },
    )

    if (refusal) await expect(updated).rejects.toMatchObject({ code: refusal })
    else await expect(updated).resolves.toMatchObject({ title: changed.title })
    const [stored] = await eventsOfOrg(org.owner, org.orgId)
    expect(stored?.title).toBe(refusal ? summit.title : changed.title)
    expect(stored?.namedTickets).toBe(!refusal)
    if (!refusal) {
      const reverted = await call(
        event.update,
        {
          orgSlug: org.slug,
          code: org.created.shortCode,
          version: 1,
          event: { ...summit, namedTickets: false },
        },
        { context },
      )
      expect(reverted.namedTickets).toBe(false)
    }
  })

  it('refuses a second save from the same version with EVENT_CONFLICT, writing nothing', async () => {
    const { owner, orgId, slug, created } = await orgWithEvent(summit)
    const saveFrom = (version: number, title: string) =>
      call(
        event.update,
        { orgSlug: slug, code: created.shortCode, version, event: { ...changed, title } },
        { context: owner },
      )

    await saveFrom(created.version, 'First save')
    const second = saveFrom(created.version, 'Second save')

    await expect(second).rejects.toMatchObject({
      code: 'EVENT_CONFLICT',
      status: 409,
      defined: true,
    })
    const [stored] = await eventsOfOrg(owner, orgId)
    expect(stored).toMatchObject({ title: 'First save', version: 1 })
  })

  it.each<[string, Partial<EventFormInput>, string | null]>([
    ['a start that has passed', { startsAt: '2020-05-20T09:00' }, null],
    [
      'an end that has passed',
      { startsAt: '2020-05-20T09:00', endsAt: '2020-05-20T17:00' },
      'BAD_REQUEST',
    ],
  ])('given %s: refused with %s', async (_, times, refusal) => {
    const { owner, orgId, slug, created } = await orgWithEvent(summit)

    const updated = call(
      event.update,
      {
        orgSlug: slug,
        code: created.shortCode,
        version: created.version,
        event: { ...changed, ...times },
      },
      { context: owner },
    )

    if (refusal) await expect(updated).rejects.toMatchObject({ code: refusal })
    else await expect(updated).resolves.toMatchObject({ title: changed.title })
    const [stored] = await eventsOfOrg(owner, orgId)
    expect(stored?.title).toBe(refusal ? summit.title : changed.title)
  })

  /** An Org's Published Event, then cancelled, and the version an edit sends. */
  async function cancelled(sends: 'current' | 'outdated') {
    const org = await orgWithPublishedEvent()
    await cancelEvent(org.owner, org, org.current.version)
    return { org, version: sends === 'current' ? await versionOf(org) : org.current.version }
  }

  it.each([
    ['a Cancelled Event', 'EVENT_CANCELLED', () => cancelled('current')],
    [
      'a Cancelled Event, from before it was cancelled',
      'EVENT_CANCELLED',
      () => cancelled('outdated'),
    ],
    [
      'a Published Event that has ended',
      'EVENT_ENDED',
      async () => {
        const org = await orgWithPublishedEvent()
        await moveEvent(org.owner, org.id, past)
        return { org, version: await versionOf(org) }
      },
    ],
  ] as const)('refuses an edit to %s with %s, writing nothing', async (_, code, arrange) => {
    const { org, version } = await arrange()

    await expect(
      call(
        event.update,
        { orgSlug: org.slug, code: org.code, version, event: changed },
        { context: org.owner },
      ),
    ).rejects.toMatchObject({ code, status: 409, defined: true })
    const [stored] = await eventsOfOrg(org.owner, org.orgId)
    expect(stored).toMatchObject({ title: 'Tech Summit' })
  })

  it('changes a Draft Event that has ended', async () => {
    const org = await orgWithPublishedEvent({}, { draft: true })
    await moveEvent(org.owner, org.id, past)

    const updated = await call(
      event.update,
      { orgSlug: org.slug, code: org.code, version: await versionOf(org), event: changed },
      { context: org.owner },
    )

    expect(updated).toMatchObject({
      title: changed.title,
      endsAt: new Date('2099-10-25T10:00:00Z'),
    })
  })

  it("refuses an edit made before another admin's publish", async () => {
    const org = await orgWithEvent(summit)
    const admin = await signedInMember(org.orgId, 'admin')
    await publish(admin, org.slug, org.created)

    await expect(
      call(
        event.update,
        {
          orgSlug: org.slug,
          code: org.created.shortCode,
          version: org.created.version,
          event: changed,
        },
        { context: org.owner },
      ),
    ).rejects.toMatchObject({ code: 'EVENT_CONFLICT' })
    const [stored] = await eventsOfOrg(org.owner, org.orgId)
    expect(stored).toMatchObject({ title: summit.title, status: 'published', currency: 'EUR' })
  })

  it('saves after a publish from the version the publish returned', async () => {
    const { owner, slug, created } = await orgWithEvent(summit)
    const published = await publish(owner, slug, created)

    const updated = await call(
      event.update,
      { orgSlug: slug, code: created.shortCode, version: published.version, event: changed },
      { context: owner },
    )

    expect(updated).toMatchObject({ title: changed.title, status: 'published', version: 2 })
  })

  it("can't change another Org's Event, even as that Org's owner by its code", async () => {
    const acme = await orgWithEvent(summit)
    const other = await ownedOrg()

    await expect(
      call(
        event.update,
        {
          orgSlug: other.slug,
          code: acme.created.shortCode,
          version: acme.created.version,
          event: changed,
        },
        { context: other.owner },
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    const [stored] = await eventsOfOrg(acme.owner, acme.orgId)
    expect(stored?.title).toBe(summit.title)
    expect(stored?.namedTickets).toBe(false)
  })
})

describe('event.get', () => {
  it.each(refusals(null))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithEvent(summit)
    const context = await contextOf(caller, org)

    const got = call(event.get, { orgSlug: org.slug, code: org.created.shortCode }, { context })

    if (refusal) await expect(got).rejects.toMatchObject({ code: refusal })
    else await expect(got).resolves.toEqual(org.created)
  })

  it.each([
    ['an unknown code', async () => ({ ...(await ownedOrg()), code: 'abcdefgh' })],
    [
      "another Org's code",
      async () => ({ ...(await ownedOrg()), code: (await orgWithEvent(summit)).created.shortCode }),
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
            startsAt: `2099-07-${day}T10:00`,
            endsAt: `2099-07-${day}T18:00`,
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
      startsAt: new Date('2099-07-03T07:00:00Z'),
      endsAt: new Date('2099-07-03T15:00:00Z'),
      coverUrl: null,
      timeZone: 'Europe/Athens',
      status: 'draft',
      shortCode: expect.any(String),
      slug: expect.stringMatching(/^day-03-[a-z2-9]{8}$/),
    })
  })

  it("never lists another Org's Events", async () => {
    const acme = await orgWithEvent({ ...summit, title: 'Acme Summit' })
    await orgWithEvent({ ...summit, title: 'Other Summit' })

    const page = await call(event.listOfOrg, { orgSlug: acme.slug }, { context: acme.owner })

    expect(page.items.map((item) => item.title)).toEqual(['Acme Summit'])
  })

  it.each(refusals(null))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithEvent(summit)
    const context = await contextOf(caller, org)

    const listed = call(event.listOfOrg, { orgSlug: org.slug }, { context })

    if (refusal) await expect(listed).rejects.toMatchObject({ code: refusal })
    else await expect(listed).resolves.toMatchObject({ items: [{ title: summit.title }] })
  })
})

describe('event.upcomingOfOrgs', () => {
  const on = (day: string) => ({ startsAt: `${day}T09:00`, endsAt: `${day}T17:00` })
  const add = (org: { owner: ORPCContext; slug: string }, title: string, day: string) =>
    call(
      event.create,
      { orgSlug: org.slug, event: { ...summit, title, ...on(day) } },
      { context: org.owner },
    )

  it("lists what is coming up in every Org of the Person, soonest first, and nothing of another's", async () => {
    const acme = await ownedOrg()
    const globex = await orgWithPublishedEvent({ title: 'Published', ...on('2099-02-01') })
    const staff = await signedInMember(globex.orgId, 'staff')
    await join(staff, acme, 'admin')
    await add(acme, 'Draft', '2099-03-01')
    const running = await add(acme, 'Running', '2099-01-01')
    await moveEvent(acme.owner, running.id, runningTimes)
    const ended = await add(acme, 'Ended', '2099-01-01')
    await moveEvent(acme.owner, ended.id, past)
    const cancelled = await add(globex, 'Cancelled', '2099-01-02')
    const { version } = await publish(globex.owner, globex.slug, cancelled)
    await cancelEvent(globex.owner, { slug: globex.slug, code: cancelled.shortCode }, version)
    await orgWithPublishedEvent({ title: 'Stranger', ...on('2099-01-03') })

    const listed = await call(event.upcomingOfOrgs, undefined, { context: staff })

    expect(listed.map(({ title, status, org }) => [title, status, org.slug])).toEqual([
      ['Running', 'draft', acme.slug],
      ['Published', 'published', globex.slug],
      ['Draft', 'draft', acme.slug],
    ])
    expect(listed[1]).toEqual({
      title: 'Published',
      startsAt: new Date('2099-02-01T07:00:00Z'),
      timeZone: 'Europe/Athens',
      status: 'published',
      slug: globex.eventSlug,
      look: 'aurora',
      registeredCount: 0,
      capacity: null,
      org: { name: 'Acme', slug: globex.slug },
    })
  })

  it('lists the 5 soonest', async () => {
    const org = await ownedOrg()
    for (const day of [6, 5, 4, 3, 2, 1]) await add(org, `Day ${day}`, `2099-07-0${day}`)

    const listed = await call(event.upcomingOfOrgs, undefined, { context: org.owner })

    expect(listed.map(({ title }) => title)).toEqual([1, 2, 3, 4, 5].map((day) => `Day ${day}`))
  })

  it('counts the pending and active Registrations of all Ticket Types, and their capacity once each has one', async () => {
    const org = await orgWithPaidTicketType({ capacity: 30 })
    const attendee = await signedInPerson('Ada')
    await register(attendee, org.code)
    await cancelOwnTicket(attendee, org.code)
    await register(await signedInPerson('Grace'), org.code)
    await buy(await signedInPerson('Bea'), org)
    const taken = async () => {
      const [listed] = await call(event.upcomingOfOrgs, undefined, { context: org.owner })
      return listed
    }

    expect(await taken()).toMatchObject({ registeredCount: 2, capacity: null })
    const [free] = await ticketTypesOf(org.owner, org.id)
    if (!free) throw new Error('No Ticket Type')
    await call(
      event.updateTicketType,
      {
        orgSlug: org.slug,
        code: org.code,
        ticketTypeId: free.id,
        version: free.version,
        ticketType: { ...free, ...alwaysOnSale, capacity: 90 },
      },
      { context: org.owner },
    )
    expect(await taken()).toMatchObject({ registeredCount: 2, capacity: 120 })
  })

  it('is empty for a Person without an Org, and refused signed out', async () => {
    await orgWithEvent(summit)
    const signedOut = testContext(createTestAuth())

    expect(
      await call(event.upcomingOfOrgs, undefined, { context: await signedInPerson('Ada') }),
    ).toEqual([])
    await expect(
      call(event.upcomingOfOrgs, undefined, { context: signedOut }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
  })
})

describe('event.changeStatus', () => {
  describe('with a Ticket Type priced above 0', () => {
    /** A Draft Event with a paid Ticket Type, its Org's Stripe account then left `as`. */
    async function draftWithPaidTickets(as: 'can_take_payments' | 'restricted' | 'disconnected') {
      const org = await orgWithPublishedEvent({}, { draft: true })
      const accountId = await connectStripe(org)
      await call(
        event.addTicketType,
        {
          orgSlug: org.slug,
          code: org.code,
          ticketType: {
            name: 'VIP',
            priceCents: 5000,
            vatRateBp: 2100,
            capacity: null,
            ...alwaysOnSale,
          },
        },
        { context: org.owner },
      )
      if (as === 'restricted') org.payments.update(accountId, { state: 'restricted' })
      if (as === 'disconnected') {
        await call(paymentAccount.disconnect, { orgSlug: org.slug }, { context: org.owner })
      }
      return org
    }

    it.each([
      'restricted',
      'disconnected',
    ] as const)('refuses to publish it with a Stripe account %s, with PAYMENTS_NOT_ENABLED', async (as) => {
      const org = await draftWithPaidTickets(as)

      await expect(publish(org.owner, org.slug, org.current)).rejects.toMatchObject({
        code: 'PAYMENTS_NOT_ENABLED',
        defined: true,
      })
      const [stored] = await eventsOfOrg(org.owner, org.orgId)
      expect(stored?.status).toBe('draft')
    })

    it('publishes it while the Stripe account can take payments', async () => {
      const org = await draftWithPaidTickets('can_take_payments')

      await expect(publish(org.owner, org.slug, org.current)).resolves.toMatchObject({
        status: 'published',
      })
    })
  })

  it('publishes a Draft Event and moves it back to Draft', async () => {
    const { owner, slug, created } = await orgWithEvent(summit)
    const code = created.shortCode

    const published = await call(
      event.changeStatus,
      { orgSlug: slug, code, version: created.version, status: 'published' },
      { context: owner },
    )
    const drafted = await call(
      event.changeStatus,
      { orgSlug: slug, code, version: published.version, status: 'draft' },
      { context: owner },
    )

    expect(published).toEqual({ ...created, status: 'published', version: 1 })
    expect(drafted).toEqual({ ...created, status: 'draft', version: 2 })
  })

  it('refuses to publish a Draft Event that has ended with EVENT_ENDED, keeping it Draft', async () => {
    const org = await orgWithPublishedEvent({}, { draft: true })
    await moveEvent(org.owner, org.id, past)
    const version = await versionOf(org)

    await expect(
      call(
        event.changeStatus,
        { orgSlug: org.slug, code: org.code, version, status: 'published' },
        { context: org.owner },
      ),
    ).rejects.toMatchObject({ code: 'EVENT_ENDED', status: 409, defined: true })
    const [stored] = await eventsOfOrg(org.owner, org.orgId)
    expect(stored).toMatchObject({ status: 'draft', version })
  })

  it('moves a Published Event that has ended back to Draft', async () => {
    const org = await orgWithPublishedEvent()
    await moveEvent(org.owner, org.id, past)

    const drafted = await call(
      event.changeStatus,
      { orgSlug: org.slug, code: org.code, version: await versionOf(org), status: 'draft' },
      { context: org.owner },
    )

    expect(drafted).toMatchObject({ status: 'draft' })
  })

  it.each([
    ['publish a Published Event', 'published', 'published'],
    ['move a Draft Event to Draft', 'draft', 'draft'],
    ['publish a Cancelled Event', 'cancelled', 'published'],
    ['move a Cancelled Event to Draft', 'cancelled', 'draft'],
  ] as const)('refuses to %s with EVENT_CONFLICT', async (_, from, to) => {
    const org = await orgWithPublishedEvent({}, { draft: from === 'draft' })
    if (from === 'cancelled') await cancelEvent(org.owner, org, org.current.version)
    // The current version, so only the status refuses the move.
    const version = await versionOf(org)

    await expect(
      call(
        event.changeStatus,
        { orgSlug: org.slug, code: org.code, version, status: to },
        { context: org.owner },
      ),
    ).rejects.toMatchObject({ code: 'EVENT_CONFLICT', status: 409, defined: true })
    const [stored] = await eventsOfOrg(org.owner, org.orgId)
    expect(stored).toMatchObject({ status: from, version })
  })

  it('refuses to publish an Event edited since it was loaded, with EVENT_CONFLICT', async () => {
    const { owner, orgId, slug, created } = await orgWithEvent(summit)
    await call(
      event.update,
      { orgSlug: slug, code: created.shortCode, version: created.version, event: summit },
      { context: owner },
    )

    await expect(publish(owner, slug, created)).rejects.toMatchObject({ code: 'EVENT_CONFLICT' })
    const [stored] = await eventsOfOrg(owner, orgId)
    expect(stored?.status).toBe('draft')
  })

  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithEvent(summit)
    const context = await contextOf(caller, org)

    const changed = call(
      event.changeStatus,
      {
        orgSlug: org.slug,
        code: org.created.shortCode,
        version: org.created.version,
        status: 'published',
      },
      { context },
    )

    if (refusal) await expect(changed).rejects.toMatchObject({ code: refusal })
    else await expect(changed).resolves.toMatchObject({ status: 'published' })
    const [stored] = await eventsOfOrg(org.owner, org.orgId)
    expect(stored?.status).toBe(refusal ? 'draft' : 'published')
  })

  it("can't publish another Org's Event, even as that Org's owner by its code", async () => {
    const acme = await orgWithEvent(summit)
    const other = await ownedOrg()

    await expect(
      call(
        event.changeStatus,
        {
          orgSlug: other.slug,
          code: acme.created.shortCode,
          version: acme.created.version,
          status: 'published',
        },
        { context: other.owner },
      ),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    const [stored] = await eventsOfOrg(acme.owner, acme.orgId)
    expect(stored?.status).toBe('draft')
  })
})

describe('event.getPublished', () => {
  const joinLink = 'https://meet.example.com/summit'

  const onlineSummit: EventFormInput = { ...summit, location: { kind: 'online', url: joinLink } }

  it('shows a Published Event to a signed-out visitor, without its join link', async () => {
    const { slug, created } = await orgWithPublishedEvent(onlineSummit)

    const page = await call(
      event.getPublished,
      { code: created.shortCode },
      { context: testContext(createTestAuth()) },
    )

    expect(page).toEqual({
      event: {
        title: 'Tech Summit',
        detailsLastDay: null,
        detailsClosed: false,
        coverUrl: null,
        bannerUrl: null,
        category: 'Conference',
        description: 'Talks and workshops.',
        startsAt: new Date('2099-07-01T07:00:00Z'),
        endsAt: new Date('2099-07-01T15:00:00Z'),
        timeZone: 'Europe/Athens',
        location: { kind: 'online' },
        shortCode: created.shortCode,
        slug: created.slug,
        org: { name: 'Acme', slug, termsUrl: null, logoUrl: null },
        status: 'published',
        sales: { state: 'on_sale' },
        namedTickets: false,
        currency: 'EUR',
        performers: [],
        sessions: [],
        questions: [],
        promoCode: null,
        offersPromoCode: false,
        ticketTypes: [
          {
            id: expect.any(String),
            name: 'General admission',
            description: '',
            priceCents: 0,
            fullPriceCents: 0,
            look: 'aurora',
            admits: wholeEvent,
            sales: { state: 'on_sale' },
            maxQuantity: 10,
            sessions: [],
          },
        ],
      },
      linkPreview: expect.any(Object),
      viewer: null,
    })
  })

  it('shows a Cancelled Event as Cancelled', async () => {
    const org = await orgWithPublishedEvent()
    await cancelEvent(org.owner, org, org.current.version)

    const page = await call(
      event.getPublished,
      { code: org.code },
      { context: testContext(createTestAuth()) },
    )

    expect(page.event).toMatchObject({ title: 'Tech Summit', status: 'cancelled' })
  })

  it('shows an in-person Event with its venue', async () => {
    const { owner, slug, created } = await orgWithEvent(summit)
    await publish(owner, slug, created)

    const page = await call(
      event.getPublished,
      { code: created.shortCode },
      { context: testContext(createTestAuth()) },
    )

    expect(page.event.location).toEqual(summit.location)
  })

  const stranger = {
    member: false,
    hasTickets: false,
    buysAgain: false,
    registered: false,
    paymentPending: false,
    canResumeCheckout: false,
    cancelled: false,
    paid: false,
    joinLink: null,
  }

  it.each([
    [
      'the owner',
      'owner',
      {
        member: true,
        hasTickets: false,
        buysAgain: false,
        registered: false,
        paymentPending: false,
        canResumeCheckout: false,
        cancelled: false,
        paid: false,
        joinLink,
      },
    ],
    [
      'a staff Member',
      'staff',
      {
        member: true,
        hasTickets: false,
        buysAgain: false,
        registered: false,
        paymentPending: false,
        canResumeCheckout: false,
        cancelled: false,
        paid: false,
        joinLink,
      },
    ],
    ['a signed-in non-Member', 'non-Member', stranger],
    ["another Org's owner", 'other owner', stranger],
    ['a signed-out visitor', 'signed out', null],
  ] as const)('gives %s the join link only as a Member', async (_, caller, viewer) => {
    const org = await orgWithPublishedEvent(onlineSummit)
    const context =
      caller === 'other owner' ? (await ownedOrg()).owner : await contextOf(caller, org)

    const { logoUrl } = await call(
      orgRouter.setLogo,
      { orgSlug: org.slug, file: new File([images.png], 'logo') },
      { context: org.owner },
    )

    const page = await call(event.getPublished, { code: org.created.shortCode }, { context })

    expect(logoUrl).toContain(`/orgs/${org.orgId}/logo/`)
    expect(page.event.org).toEqual({ name: 'Acme', slug: org.slug, termsUrl: null, logoUrl })
    expect(page.viewer).toEqual(viewer)
  })

  it.each([
    [
      'a Draft Event',
      async () => {
        const { owner, created } = await orgWithEvent(summit)
        return { owner, code: created.shortCode }
      },
    ],
    [
      'an Event moved back to Draft',
      async () => {
        const { owner, slug, created, current } = await orgWithPublishedEvent(onlineSummit)
        await call(
          event.changeStatus,
          { orgSlug: slug, code: created.shortCode, version: current.version, status: 'draft' },
          { context: owner },
        )
        const code = created.shortCode
        return { owner, code }
      },
    ],
    ['an unknown code', async () => ({ owner: (await ownedOrg()).owner, code: 'abcdefgh' })],
  ])('answers NOT_FOUND for %s, even to its owner', async (_, arrange) => {
    const { owner, code } = await arrange()

    await expect(call(event.getTickets, { code }, { context: owner })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
    for (const context of [owner, (await ownedOrg()).owner, testContext(createTestAuth())]) {
      await expect(call(event.getPublished, { code }, { context })).rejects.toMatchObject({
        code: 'NOT_FOUND',
      })
    }
  })
})

describe('event.preview', () => {
  const joinLink = 'https://meet.example.com/summit'

  it.each([
    ['owner', false],
    ['admin', false],
    ['staff', false],
    ['non-Member', true],
    ['signed out', true],
  ] as const)('as %s: refused as not found: %s', async (caller, refused) => {
    const org = await orgWithEvent(summit)
    const context = await contextOf(caller, org)

    const previewed = call(
      event.preview,
      { orgSlug: org.slug, code: org.created.shortCode },
      { context },
    )

    if (refused) await expect(previewed).rejects.toMatchObject({ code: 'NOT_FOUND' })
    else await expect(previewed).resolves.toMatchObject({ event: { title: 'Tech Summit' } })
  })

  it('shows an online Draft as its public page will, without its join link or a viewer', async () => {
    const online: EventFormInput = { ...summit, location: { kind: 'online', url: joinLink } }
    const { owner, slug, created } = await orgWithEvent(online)
    const code = created.shortCode

    const preview = await call(event.preview, { orgSlug: slug, code }, { context: owner })
    await publish(owner, slug, created)
    const published = await call(
      event.getPublished,
      { code },
      { context: testContext(createTestAuth()) },
    )

    expect(preview).toEqual({ event: { ...published.event, status: 'draft' } })
    expect(JSON.stringify(preview)).not.toContain(joinLink)
  })

  it.each([
    ['a Published Event', async () => orgWithPublishedEvent()],
    [
      'a Cancelled Event',
      async () => {
        const org = await orgWithPublishedEvent()
        await cancelEvent(org.owner, org, org.current.version)
        return org
      },
    ],
    [
      "another Org's Draft",
      async () => ({ ...(await ownedOrg()), code: (await orgWithEvent(summit)).created.shortCode }),
    ],
  ])('answers NOT_FOUND for %s', async (_, arrange) => {
    const { owner, slug, code } = await arrange()

    await expect(
      call(event.preview, { orgSlug: slug, code }, { context: owner }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})

describe('the event table', () => {
  it.each([
    ['a venue and a join link', { onlineUrl: 'https://meet.example.com' }],
    ['a venue name without an address', { venueAddress: null }],
    ['an end before the start', { endsAt: new Date('2099-07-01T06:00:00Z') }],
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
          startsAt: new Date('2099-07-01T07:00:00Z'),
          endsAt: new Date('2099-07-01T15:00:00Z'),
          timeZone: 'Europe/Athens',
          venueName: 'Megaron',
          venueAddress: 'Athens',
          shortCode: 'abcdefgh',
          currency: 'EUR',
          ...change,
        }),
    ).rejects.toMatchObject({ cause: { code: '23514' } })
  })
})
