import { call } from '@orpc/server'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { contextOf, onOwnConnection, refusals, signedInPerson } from '#/testing/auth'
import {
  addFreeTicketType,
  addPromoCode,
  cancelEvent,
  cancelOwnTicket,
  moveEvent,
  orgWithPublishedEvent,
  type PublishedOrg,
  past,
  register,
  versionOf,
} from '#/testing/event'
import { event } from './event.router'

function page(context: ORPCContext, org: PublishedOrg, paged: { cursor?: string; limit?: number }) {
  return call(event.promoCodes, { orgSlug: org.slug, code: org.code, ...paged }, { context })
}

async function list(context: ORPCContext, org: PublishedOrg) {
  return (await page(context, org, {})).items
}

/** Registers a new Person with the promo code `promoCodeId`, which no procedure sells with yet. */
async function registerWith(org: PublishedOrg, promoCodeId: string) {
  const person = await signedInPerson('Ada')
  await register(person, org.code)
  await org.owner
    .getDb()
    .update(schema.registration)
    .set({ promoCodeId })
    .where(eq(schema.registration.eventId, org.id))
  return person
}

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
    const { id } = await addPromoCode(org.owner, org, { code: 'MARIA', maxTickets: 1 })
    const person = await registerWith(org, id)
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
        { id: org.ticketTypeId, name: 'General admission' },
        { id: second.id, name: 'VIP' },
      ],
      maxTickets: 50,
      startsAt: new Date('2098-01-10T07:00:00Z'),
      endsAt: new Date('2098-01-15T21:59:00Z'),
      version: 0,
      usedCount: 0,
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

  it.each([
    [
      'EVENT_CANCELLED',
      async (org: PublishedOrg) => cancelEvent(org.owner, org, await versionOf(org)),
    ],
    ['EVENT_ENDED', (org: PublishedOrg) => moveEvent(org.owner, org.id, past)],
  ] as const)('is refused with %s once the Event takes no edits', async (code, close) => {
    const org = await orgWithPublishedEvent()
    await close(org)

    await expect(addPromoCode(org.owner, org, { code: 'MARIA' })).rejects.toMatchObject({
      code,
      defined: true,
    })
    expect(await list(org.owner, org)).toEqual([])
  })
})
