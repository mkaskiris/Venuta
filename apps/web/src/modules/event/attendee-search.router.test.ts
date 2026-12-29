import { call } from '@orpc/server'
import { describe, expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { contextOf, emailOf, refusals, signedInPerson } from '#/testing/auth'
import {
  orderNamedTickets,
  orgWithPublishedEvent,
  publish,
  summit,
  versionOf,
} from '#/testing/event'
import { guestEmail } from '#/testing/guests'
import { event } from './event.router'

type EventKey = { slug: string; code: string }

/** Every seat the search finds, read a page of one at a time. */
async function searchAll(context: ORPCContext, org: EventKey, search: string) {
  const seats: { id: string; name: string | null }[] = []
  let cursor: string | undefined
  do {
    const page = await call(
      event.listRegistrations,
      { orgSlug: org.slug, code: org.code, search, cursor, limit: 1 },
      { context },
    )
    seats.push(...page.items)
    cursor = page.nextCursor ?? undefined
  } while (cursor)
  return seats
}

async function namesFound(context: ORPCContext, org: EventKey, search: string) {
  const seats = await searchAll(context, org, search)
  expect(new Set(seats.map((seat) => seat.id)).size).toBe(seats.length)
  return seats.map((seat) => seat.name).sort()
}

/**
 * The owner buys named tickets for Grace Hopper and Νίκος. After the Event stops naming
 * tickets, ΚΩΣΤΑΣ buys his own seat and two unnamed ones. Grace also holds a seat at the
 * Org's other Event, and ΚΩΣΤΑΣ buys tickets for himself and Grace at another Org's Event.
 */
async function doorList() {
  const grace = { name: 'Grace Hopper', email: guestEmail('grace.hopper') }
  const org = await orgWithPublishedEvent({ namedTickets: true })
  await orderNamedTickets(org, [grace, { name: 'Νίκος', email: guestEmail('nikos') }])
  await call(
    event.update,
    {
      orgSlug: org.slug,
      code: org.code,
      version: await versionOf(org),
      event: { ...summit, namedTickets: false },
    },
    { context: org.owner },
  )
  const kostas = await signedInPerson('ΚΩΣΤΑΣ')
  await call(
    event.register,
    { code: org.code, tickets: [{ ticketTypeId: org.ticketTypeId, dates: null, quantity: 3 }] },
    { context: kostas },
  )

  const created = await call(
    event.create,
    { orgSlug: org.slug, event: { ...summit, title: 'Afterparty', namedTickets: true } },
    { context: org.owner },
  )
  await publish(org.owner, org.slug, created)
  const [ticketType] = await call(
    event.ticketTypes,
    { orgSlug: org.slug, code: created.shortCode },
    { context: org.owner },
  )
  if (!ticketType) throw new Error('No Ticket Type')
  await orderNamedTickets({ ...org, code: created.shortCode }, [grace], ticketType.id)

  const other = await orgWithPublishedEvent({ namedTickets: true })
  const attendees = [{ name: 'ΚΩΣΤΑΣ', email: await emailOf(kostas) }, grace]
  await call(
    event.register,
    {
      code: other.code,
      tickets: [{ ticketTypeId: other.ticketTypeId, dates: null, quantity: 2, attendees }],
    },
    { context: kostas },
  )

  return org
}

describe('event.listRegistrations with a search', () => {
  it.each([
    ['  grace  ', ['Grace Hopper']],
    ['HOPPER@EXAMPLE', ['Grace Hopper']],
    ['owner', ['Grace Hopper', 'Νίκος']],
    ['ΚΩΣ', [null, null, 'ΚΩΣΤΑΣ']],
    ['κως', [null, null, 'ΚΩΣΤΑΣ']],
    ['κωστ', [null, null, 'ΚΩΣΤΑΣ']],
    ['ΝΊΚΟΣ', ['Νίκος']],
    ['gr_ce', []],
    ['%', []],
    ['nobody', []],
    ['   ', ['Grace Hopper', null, null, 'ΚΩΣΤΑΣ', 'Νίκος']],
  ] as const)('finds %j across pages among this Event’s Attendees and Buyers', async (search, expected) => {
    const org = await doorList()

    expect(await namesFound(org.owner, org, search)).toEqual(expected)
  })

  it("finds the seats a Buyer bought for others by part of the Buyer's email", async () => {
    const org = await doorList()
    const local = (await emailOf(org.owner)).split('@')[0] ?? ''

    expect(await namesFound(org.owner, org, local.slice(4, 16).toUpperCase())).toEqual([
      'Grace Hopper',
      'Νίκος',
    ])
  })

  it.each(refusals(null))('lets %s search, or refuses with %s', async (caller, refusal) => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    await orderNamedTickets(org, [{ name: 'Grace Hopper', email: guestEmail('grace.hopper') }])
    const context = await contextOf(caller, org)

    const searched = call(
      event.listRegistrations,
      { orgSlug: org.slug, code: org.code, search: 'grace' },
      { context },
    )

    if (refusal) await expect(searched).rejects.toMatchObject({ code: refusal })
    else expect((await searched).items).toEqual([expect.objectContaining({ name: 'Grace Hopper' })])
  })
})
