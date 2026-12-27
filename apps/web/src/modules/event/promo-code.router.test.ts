import { call } from '@orpc/server'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { contextOf, onOwnConnection, refusals, signedInPerson } from '#/testing/auth'
import {
  addFreeTicketType,
  addPromoCode,
  buy,
  cancelEvent,
  cancelOwnTicket,
  moveEvent,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  type PublishedOrg,
  past,
  register,
  updatePromoCode,
  versionOf,
} from '#/testing/event'
import { event } from './event.router'

function page(context: ORPCContext, org: PublishedOrg, paged: { cursor?: string; limit?: number }) {
  return call(event.promoCodes, { orgSlug: org.slug, code: org.code, ...paged }, { context })
}

async function list(context: ORPCContext, org: PublishedOrg) {
  return (await page(context, org, {})).items
}

/** Turns the promo code `promoCodeId` on or off. */
function turn(context: ORPCContext, org: PublishedOrg, promoCodeId: string, on: boolean) {
  return call(
    event.turnPromoCode,
    { orgSlug: org.slug, code: org.code, promoCodeId, on },
    { context },
  )
}

function remove(
  context: ORPCContext,
  org: PublishedOrg,
  { id, version }: { id: string; version: number },
) {
  return call(
    event.deletePromoCode,
    { orgSlug: org.slug, code: org.code, promoCodeId: id, version },
    { context },
  )
}

function removeTicketType(org: PublishedOrg, ticketTypeId: string) {
  return call(
    event.deleteTicketType,
    { orgSlug: org.slug, code: org.code, ticketTypeId },
    { context: org.owner },
  )
}

/** Registers a new Person with the promo code `promoCode`. */
async function registerWith(org: PublishedOrg, promoCode: string) {
  const person = await signedInPerson('Ada')
  await register(person, org.code, undefined, { promoCode })
  return person
}

const closings = [
  [
    'EVENT_CANCELLED',
    async (org: PublishedOrg) => cancelEvent(org.owner, org, await versionOf(org)),
  ],
  ['EVENT_ENDED', (org: PublishedOrg) => moveEvent(org.owner, org.id, past)],
] as const

describe('event.promoCodes', () => {
  it.each(refusals(null))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithPublishedEvent()
    const added = await addPromoCode(org.owner, org, { code: 'MARIA' })

    const listed = list(await contextOf(caller, org), org)

    if (refusal) await expect(listed).rejects.toMatchObject({ code: refusal })
    else await expect(listed).resolves.toEqual([added])
  })

  it('lists only the codes of that Event, last created first, a page at a time', async () => {
    const [org, other] = await Promise.all([orgWithPublishedEvent(), orgWithPublishedEvent()])
    const foreign = await addPromoCode(other.owner, other, { code: 'FIRST' })
    for (const code of ['FIRST', 'SECOND', 'THIRD']) await addPromoCode(org.owner, org, { code })

    const first = await page(org.owner, org, { limit: 2 })
    const second = await page(org.owner, org, { limit: 2, cursor: first.nextCursor ?? '' })

    expect(first.items.map(({ code }) => code)).toEqual(['THIRD', 'SECOND'])
    expect(second).toMatchObject({ items: [{ code: 'FIRST' }], nextCursor: null })
    expect(await page(org.owner, org, { cursor: foreign.id })).toMatchObject({ items: [] })
  })

  it("doesn't find another Org's Event under the Member's own Org", async () => {
    const [org, other] = await Promise.all([orgWithPublishedEvent(), orgWithPublishedEvent()])
    const mixed = { ...org, code: other.code }

    await expect(list(org.owner, mixed)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(addPromoCode(org.owner, mixed, { code: 'MARIA' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
    expect(await list(other.owner, other)).toEqual([])
  })

  it('counts pending and active tickets against the limit, and frees a cancelled one', async () => {
    const org = await orgWithPublishedEvent()
    await addPromoCode(org.owner, org, { code: 'MARIA', maxTickets: 1 })
    const person = await registerWith(org, 'MARIA')
    expect(await list(org.owner, org)).toMatchObject([{ state: 'used_up', usedCount: 1 }])

    const setStatus = (status: 'pending' | 'active') =>
      org.owner
        .getDb()
        .update(schema.registration)
        .set({ status })
        .where(eq(schema.registration.eventId, org.id))
    await setStatus('pending')
    expect(await list(org.owner, org)).toMatchObject([{ state: 'used_up', usedCount: 1 }])

    await setStatus('active')
    await cancelOwnTicket(person, org.code)
    expect(await list(org.owner, org)).toMatchObject([{ state: 'working', usedCount: 0 }])
  })
})

describe('event.addPromoCode', () => {
  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithPublishedEvent()

    const added = addPromoCode(await contextOf(caller, org), org, { code: 'MARIA' })

    if (refusal) await expect(added).rejects.toMatchObject({ code: refusal })
    else await expect(added).resolves.toMatchObject({ code: 'MARIA' })
    expect(await list(org.owner, org)).toHaveLength(refusal ? 0 : 1)
  })

  it.each([
    ['a percentage', { kind: 'percentage', bp: 1050 }],
    ['an amount', { kind: 'amount', cents: 1500 }],
  ] as const)('stores %s and every limit', async (_, discount) => {
    const org = await orgWithPublishedEvent()
    const second = await addFreeTicketType(org)
    await addFreeTicketType(org)

    const added = await addPromoCode(org.owner, org, {
      code: ' speaker-1 ',
      discount,
      ticketTypeIds: [second.id, org.ticketTypeId],
      maxTickets: 50,
      startsAt: '2098-01-10T09:00',
      endsAt: '2098-01-15T23:59',
    })

    expect(added).toEqual({
      id: expect.any(String),
      code: 'SPEAKER-1',
      discount,
      ticketTypes: [
        { id: org.ticketTypeId, name: 'General admission', priceCents: 0 },
        { id: second.id, name: 'VIP', priceCents: 0 },
      ],
      maxTickets: 50,
      startsAt: new Date('2098-01-10T07:00:00Z'),
      endsAt: new Date('2098-01-15T21:59:00Z'),
      version: 0,
      usedCount: 0,
      soldCount: 0,
      salesCents: 0,
      hasRegistrations: false,
      state: 'scheduled',
    })
    expect(await list(org.owner, org)).toEqual([added])
  })

  // Athens moves its clocks forward on 30 March 2098 and back on 26 October 2098.
  it('reads the start and end in the time zone, each at its own offset across a clock change', async () => {
    const org = await orgWithPublishedEvent()

    const added = await addPromoCode(org.owner, org, {
      code: 'SPRING',
      startsAt: '2098-03-01T09:00',
      endsAt: '2098-06-01T09:00',
    })

    expect(added).toMatchObject({
      startsAt: new Date('2098-03-01T07:00:00Z'),
      endsAt: new Date('2098-06-01T06:00:00Z'),
    })
  })

  it('refuses text the Event uses, in any case, and takes it on another Event', async () => {
    const [org, other] = await Promise.all([orgWithPublishedEvent(), orgWithPublishedEvent()])
    const first = await addPromoCode(org.owner, org, { code: 'MARIA' })

    await expect(addPromoCode(org.owner, org, { code: 'maria' })).rejects.toMatchObject({
      code: 'PROMO_CODE_TAKEN',
      defined: true,
    })
    await expect(addPromoCode(other.owner, other, { code: 'maria' })).resolves.toMatchObject({
      code: 'MARIA',
    })
    expect(await list(org.owner, org)).toEqual([first])
  })

  it('takes one of two with the same text at once', async () => {
    const org = await orgWithPublishedEvent()

    const both = await Promise.allSettled([
      addPromoCode(org.owner, org, { code: 'MARIA' }),
      addPromoCode(onOwnConnection(org.owner), org, { code: 'MARIA' }),
    ])

    expect(both.filter(({ status }) => status === 'rejected')).toMatchObject([
      { reason: { code: 'PROMO_CODE_TAKEN' } },
    ])
    expect(await list(org.owner, org)).toHaveLength(1)
  })

  it("refuses another Event's Ticket Type, also beside one of its own", async () => {
    const [org, other] = await Promise.all([orgWithPublishedEvent(), orgWithPublishedEvent()])

    for (const ticketTypeIds of [[other.ticketTypeId], [org.ticketTypeId, other.ticketTypeId]]) {
      await expect(
        addPromoCode(org.owner, org, { code: 'MARIA', ticketTypeIds }),
      ).rejects.toMatchObject({ code: 'TICKET_TYPE_NOT_ON_EVENT', defined: true })
    }
    expect(await list(org.owner, org)).toEqual([])
  })

  it.each(closings)('is refused with %s once the Event takes no edits', async (code, close) => {
    const org = await orgWithPublishedEvent()
    await close(org)

    await expect(addPromoCode(org.owner, org, { code: 'MARIA' })).rejects.toMatchObject({
      code,
      defined: true,
    })
    expect(await list(org.owner, org)).toEqual([])
  })
})

describe('event.updatePromoCode', () => {
  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithPublishedEvent()
    const added = await addPromoCode(org.owner, org, { code: 'MARIA' })

    const updated = updatePromoCode(await contextOf(caller, org), org, added, { code: 'MARIO' })

    if (refusal) await expect(updated).rejects.toMatchObject({ code: refusal })
    else await expect(updated).resolves.toMatchObject({ code: 'MARIO' })
    expect(await list(org.owner, org)).toMatchObject([{ code: refusal ? 'MARIA' : 'MARIO' }])
  })

  it('replaces everything about an unused code, and keeps it off', async () => {
    const org = await orgWithPublishedEvent()
    const vip = await addFreeTicketType(org)
    const { id } = await addPromoCode(org.owner, org, {
      code: 'MARIA',
      discount: { kind: 'percentage', bp: 1000 },
      ticketTypeIds: [org.ticketTypeId],
      startsAt: '2098-01-10T09:00',
    })
    const off = await turn(org.owner, org, id, false)

    const updated = await updatePromoCode(org.owner, org, off, {
      code: 'mario',
      discount: { kind: 'amount', cents: 1500 },
      ticketTypeIds: [vip.id],
      maxTickets: 5,
      endsAt: '2098-01-15T23:59',
    })

    expect(updated).toEqual({
      id,
      code: 'MARIO',
      discount: { kind: 'amount', cents: 1500 },
      ticketTypes: [{ id: vip.id, name: 'VIP', priceCents: 0 }],
      maxTickets: 5,
      startsAt: null,
      endsAt: new Date('2098-01-15T21:59:00Z'),
      version: off.version + 1,
      usedCount: 0,
      soldCount: 0,
      salesCents: 0,
      hasRegistrations: false,
      state: 'off',
    })
    expect(await list(org.owner, org)).toEqual([updated])
    await expect(
      updatePromoCode(org.owner, org, updated, { code: 'MARIO' }),
    ).resolves.toMatchObject({ discount: null, ticketTypes: [] })
  })

  it('changes later Orders only', async () => {
    const org = await orgWithPaidTicketType()
    const half = { kind: 'percentage', bp: 5000 } as const
    const added = await addPromoCode(org.owner, org, { code: 'EARLY', discount: half })
    const buyWith = async (name: string) =>
      buy({ ...(await signedInPerson(name)), payments: org.payments }, org, { promoCode: 'EARLY' })
    await buyWith('First')

    await updatePromoCode(org.owner, org, added, { code: 'EARLY' })
    await buyWith('Second')

    const sold = await org.owner
      .getDb()
      .select({ priceCents: schema.registration.priceCents })
      .from(schema.registration)
      .where(eq(schema.registration.eventId, org.id))
      .orderBy(schema.registration.createdAt)
    expect(sold).toEqual([{ priceCents: 6050 }, { priceCents: 12100 }])
  })

  it('takes an end in the past, but not one before the start', async () => {
    const org = await orgWithPublishedEvent()
    const added = await addPromoCode(org.owner, org, { code: 'MARIA' })
    const period = { startsAt: '2020-01-01T09:00', endsAt: '2020-02-01T09:00' }

    const ended = await updatePromoCode(org.owner, org, added, { code: 'MARIA', ...period })

    expect(ended).toMatchObject({ state: 'ended', endsAt: new Date('2020-02-01T07:00:00Z') })
    await expect(
      updatePromoCode(org.owner, org, ended, {
        code: 'MARIA',
        ...period,
        endsAt: '2019-12-31T09:00',
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })

  it.each([
    ['active', false],
    ['cancelled', true],
  ])('keeps the text of a code with an %s Registration, and changes the rest', async (_, cancelled) => {
    const org = await orgWithPublishedEvent()
    const added = await addPromoCode(org.owner, org, { code: 'MARIA' })
    const person = await registerWith(org, 'MARIA')
    if (cancelled) await cancelOwnTicket(person, org.code)

    await expect(updatePromoCode(org.owner, org, added, { code: 'MARIO' })).rejects.toMatchObject({
      code: 'PROMO_CODE_TEXT_FIXED',
      defined: true,
    })
    await expect(
      updatePromoCode(org.owner, org, added, { code: 'maria', maxTickets: 9 }),
    ).resolves.toMatchObject({ code: 'MARIA', maxTickets: 9, hasRegistrations: true })
  })

  it('refuses a ticket limit below the places used, and says how many', async () => {
    const org = await orgWithPublishedEvent()
    const added = await addPromoCode(org.owner, org, { code: 'MARIA', maxTickets: 5 })
    await registerWith(org, 'MARIA')
    await registerWith(org, 'MARIA')

    await expect(
      updatePromoCode(org.owner, org, added, { code: 'MARIA', maxTickets: 1 }),
    ).rejects.toMatchObject({
      code: 'PROMO_CODE_LIMIT_BELOW_USED',
      message: "This code is used for 2 tickets, so its number of tickets can't be lower.",
      defined: true,
    })
    expect(await list(org.owner, org)).toMatchObject([{ maxTickets: 5, version: 0 }])
    await expect(
      updatePromoCode(org.owner, org, added, { code: 'MARIA', maxTickets: 2 }),
    ).resolves.toMatchObject({ state: 'used_up' })
  })

  it('takes one of two edits of the same copy at once, and changes nothing for the other', async () => {
    const org = await orgWithPublishedEvent()
    const added = await addPromoCode(org.owner, org, { code: 'MARIA' })

    const both = await Promise.allSettled([
      updatePromoCode(org.owner, org, added, { code: 'FIRST', ticketTypeIds: [org.ticketTypeId] }),
      updatePromoCode(onOwnConnection(org.owner), org, added, { code: 'SECOND' }),
    ])

    expect(both.filter(({ status }) => status === 'rejected')).toMatchObject([
      { reason: { code: 'PROMO_CODE_CONFLICT', defined: true } },
    ])
    const saved = both.flatMap((each) => (each.status === 'fulfilled' ? [each.value] : []))
    expect(await list(org.owner, org)).toEqual(saved)
  })

  it("refuses another code's text and another Event's Ticket Type, changing nothing", async () => {
    const [org, other] = await Promise.all([orgWithPublishedEvent(), orgWithPublishedEvent()])
    const added = await addPromoCode(org.owner, org, {
      code: 'MARIA',
      ticketTypeIds: [org.ticketTypeId],
    })
    await addPromoCode(org.owner, org, { code: 'TAKEN' })

    await expect(updatePromoCode(org.owner, org, added, { code: 'taken' })).rejects.toMatchObject({
      code: 'PROMO_CODE_TAKEN',
      defined: true,
    })
    await expect(
      updatePromoCode(org.owner, org, added, {
        code: 'MARIA',
        ticketTypeIds: [other.ticketTypeId],
      }),
    ).rejects.toMatchObject({ code: 'TICKET_TYPE_NOT_ON_EVENT', defined: true })
    expect((await list(org.owner, org)).at(-1)).toEqual(added)
  })
})

describe('event.turnPromoCode', () => {
  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithPublishedEvent()
    const { id } = await addPromoCode(org.owner, org, { code: 'MARIA' })
    const context = await contextOf(caller, org)

    if (refusal) {
      await expect(turn(context, org, id, false)).rejects.toMatchObject({ code: refusal })
      expect(await list(org.owner, org)).toMatchObject([{ state: 'working' }])
      await turn(org.owner, org, id, false)
      await expect(turn(context, org, id, true)).rejects.toMatchObject({ code: refusal })
      expect(await list(org.owner, org)).toMatchObject([{ state: 'off' }])
    } else {
      await expect(turn(context, org, id, false)).resolves.toMatchObject({ state: 'off' })
      await expect(turn(context, org, id, true)).resolves.toMatchObject({ state: 'working' })
    }
  })

  it('outdates an open edit, but only when it changes something', async () => {
    const org = await orgWithPublishedEvent()
    const added = await addPromoCode(org.owner, org, { code: 'MARIA' })

    const off = await turn(org.owner, org, added.id, false)

    await expect(updatePromoCode(org.owner, org, added, { code: 'MARIA' })).rejects.toMatchObject({
      code: 'PROMO_CODE_CONFLICT',
    })
    await expect(turn(org.owner, org, added.id, false)).resolves.toEqual(off)
  })
})

describe('event.deletePromoCode', () => {
  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithPublishedEvent()
    const added = await addPromoCode(org.owner, org, {
      code: 'MARIA',
      ticketTypeIds: [org.ticketTypeId],
    })

    const removed = remove(await contextOf(caller, org), org, added)

    if (refusal) await expect(removed).rejects.toMatchObject({ code: refusal })
    else await expect(removed).resolves.toBeUndefined()
    expect(await list(org.owner, org)).toHaveLength(refusal ? 1 : 0)
  })

  it('refuses a code edited since the copy that was confirmed', async () => {
    const org = await orgWithPublishedEvent()
    const added = await addPromoCode(org.owner, org, { code: 'OLD' })
    await updatePromoCode(org.owner, org, added, { code: 'NEW' })

    await expect(remove(org.owner, org, added)).rejects.toMatchObject({
      code: 'PROMO_CODE_CONFLICT',
      defined: true,
    })
    expect(await list(org.owner, org)).toMatchObject([{ code: 'NEW' }])
  })

  it.each([
    'pending',
    'active',
    'cancelled',
  ] as const)('refuses a code with a %s Registration', async (status) => {
    const org = await orgWithPublishedEvent()
    const added = await addPromoCode(org.owner, org, { code: 'MARIA' })
    const person = await registerWith(org, 'MARIA')
    if (status === 'pending') {
      await org.owner
        .getDb()
        .update(schema.registration)
        .set({ status })
        .where(eq(schema.registration.eventId, org.id))
    }
    if (status === 'cancelled') await cancelOwnTicket(person, org.code)

    await expect(remove(org.owner, org, added)).rejects.toMatchObject({
      code: 'PROMO_CODE_HAS_REGISTRATIONS',
      defined: true,
    })
    expect(await list(org.owner, org)).toHaveLength(1)
  })
})

describe('changing a promo code', () => {
  /** Every way to change `promoCode`, on `org`'s Event. */
  const changes = (org: PublishedOrg, promoCode: { id: string; version: number }) => [
    () => updatePromoCode(org.owner, org, promoCode, { code: 'MARIO' }),
    () => turn(org.owner, org, promoCode.id, false),
    () => remove(org.owner, org, promoCode),
  ]

  it.each(closings)('is refused with %s once the Event takes no edits', async (code, close) => {
    const org = await orgWithPublishedEvent()
    const added = await addPromoCode(org.owner, org, { code: 'MARIA' })
    await close(org)

    for (const change of changes(org, added)) {
      await expect(change()).rejects.toMatchObject({ code, defined: true })
    }
    expect(await list(org.owner, org)).toEqual([added])
  })

  it("doesn't find one on another Event or in another Org", async () => {
    const [org, other] = await Promise.all([orgWithPublishedEvent(), orgWithPublishedEvent()])
    const theirs = await addPromoCode(other.owner, other, { code: 'MARIA' })

    for (const under of [org, { ...org, code: other.code }]) {
      for (const change of changes(under, theirs)) {
        await expect(change()).rejects.toMatchObject({ code: 'NOT_FOUND' })
      }
    }
    expect(await list(other.owner, other)).toEqual([theirs])
  })
})

describe('deleting a Ticket Type that promo codes are limited to', () => {
  it('is refused, naming every such code, until none names it', async () => {
    const org = await orgWithPublishedEvent()
    const vip = await addFreeTicketType(org)
    const limited = { ticketTypeIds: [vip.id] }
    const first = await addPromoCode(org.owner, org, { code: 'SPEAKER', ...limited })
    const second = await addPromoCode(org.owner, org, { code: 'PRESS', ...limited })
    await addPromoCode(org.owner, org, { code: 'EVERYONE' })
    await addPromoCode(org.owner, org, { code: 'OTHERS', ticketTypeIds: [org.ticketTypeId] })
    const refusal = { code: 'TICKET_TYPE_HAS_PROMO_CODES', defined: true }

    await expect(removeTicketType(org, vip.id)).rejects.toMatchObject({
      ...refusal,
      message:
        'The promo codes PRESS and SPEAKER are limited to this ticket type. Edit or delete them first.',
    })
    await updatePromoCode(org.owner, org, first, {
      code: 'SPEAKER',
      ticketTypeIds: [org.ticketTypeId],
    })
    await expect(removeTicketType(org, vip.id)).rejects.toMatchObject({
      ...refusal,
      message: 'The promo code PRESS is limited to this ticket type. Edit or delete it first.',
    })
    await remove(org.owner, org, second)

    await expect(removeTicketType(org, vip.id)).resolves.toBeUndefined()
  })
})
