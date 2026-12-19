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
 * The owner (Owner) buys Grace Hopper's and Lin Wu's named tickets, then the Event stops naming
 * tickets and Ivy Moss buys three seats: her own and two unnamed. Grace Hopper also holds a seat
 * at the Org's other Event, and Ivy buys her own and Grace Hopper's at another Org's Event.
 */
async function doorList() {
  const grace = { name: 'Grace Hopper', email: 'grace.hopper@example.com' }
  const org = await orgWithPublishedEvent({ namedTickets: true })
  await orderNamedTickets(org, [grace, { name: 'Lin Wu', email: 'lin@example.com' }])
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
  const ivy = await signedInPerson('Ivy Moss')
  await call(
    event.register,
    { code: org.code, tickets: [{ ticketTypeId: org.ticketTypeId, quantity: 3 }] },
    { context: ivy },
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
  const attendees = [{ name: 'Ivy Moss', email: await emailOf(ivy) }, grace]
  await call(
    event.register,
    { code: other.code, tickets: [{ ticketTypeId: other.ticketTypeId, quantity: 2, attendees }] },
    { context: ivy },
  )

  return org
}

describe('event.listRegistrations with a search', () => {
  it.each([
    ['  grace  ', ['Grace Hopper']],
    ['HOPPER@EXAMPLE', ['Grace Hopper']],
    ['owner', ['Grace Hopper', 'Lin Wu']],
    ['ivy', ['Ivy Moss', null, null]],
    ['gr_ce', []],
    ['%', []],
    ['nobody', []],
    ['   ', ['Grace Hopper', 'Ivy Moss', 'Lin Wu', null, null]],
  ] as const)('finds %j across pages among this Event’s Attendees and Buyers', async (search, expected) => {
    const org = await doorList()

    expect(await namesFound(org.owner, org, search)).toEqual(expected)
  })

  it("finds the seats a Buyer bought for others by part of the Buyer's email", async () => {
    const org = await doorList()
    const local = (await emailOf(org.owner)).split('@')[0] ?? ''

    expect(await namesFound(org.owner, org, local.slice(4, 16).toUpperCase())).toEqual([
      'Grace Hopper',
      'Lin Wu',
    ])
  })

  it.each(refusals(null))('lets %s search, or refuses with %s', async (caller, refusal) => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    await orderNamedTickets(org, [{ name: 'Grace Hopper', email: 'grace.hopper@example.com' }])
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
