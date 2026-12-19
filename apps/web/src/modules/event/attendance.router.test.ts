import { call } from '@orpc/server'
import type { AttendanceFilter } from '@venuta/core/rules'
import { describe, expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { contextOf, refusals, signedInPerson } from '#/testing/auth'
import {
  buy,
  cancelOwnTicket,
  markCheckedIn,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  publish,
  register,
  summit,
} from '#/testing/event'
import { event } from './event.router'

type EventKey = { slug: string; code: string }

function attendanceOf(context: ORPCContext, org: EventKey) {
  return call(event.attendance, { orgSlug: org.slug, code: org.code }, { context })
}

async function seatOf(context: ORPCContext, org: EventKey, name: string) {
  const { items } = await call(
    event.listRegistrations,
    { orgSlug: org.slug, code: org.code },
    { context },
  )
  const seat = items.find((item) => item.name === name)
  if (!seat) throw new Error(`No seat for ${name}`)
  return seat
}

/** Checks in the seat of `name`, as the attendee list shows it, as the context's Member. */
async function checkInSeatOf(context: ORPCContext, org: EventKey, name: string) {
  const seat = await seatOf(context, org, name)
  await call(
    event.checkIn,
    { orgSlug: org.slug, code: org.code, registrationId: seat.id, version: seat.version },
    { context },
  )
}

/** Every seat the list shows under `attendance` and `search`, read a page of one at a time. */
async function namesListed(
  context: ORPCContext,
  org: EventKey,
  attendance?: AttendanceFilter,
  search?: string,
) {
  const names: (string | null)[] = []
  let cursor: string | undefined
  do {
    const page = await call(
      event.listRegistrations,
      { orgSlug: org.slug, code: org.code, attendance, search, cursor, limit: 1 },
      { context },
    )
    names.push(...page.items.map((item) => item.name))
    cursor = page.nextCursor ?? undefined
  } while (cursor)
  return names.sort()
}

/**
 * Ada is checked in and Bo is expected. Pia's paid seat is pending, and Cy cancelled a seat
 * that still has a Check-in time. Dee is checked in at the Org's other Event, and Eve at
 * another Org's Event.
 */
async function doorList() {
  const org = await orgWithPaidTicketType()
  await register(await signedInPerson('Ada'), org.code)
  await register(await signedInPerson('Bo'), org.code)
  await buy(await signedInPerson('Pia'), org)
  const cy = await signedInPerson('Cy')
  await register(cy, org.code)
  await cancelOwnTicket(cy, org.code)
  await markCheckedIn(org.owner, (await seatOf(org.owner, org, 'Cy')).id)
  await checkInSeatOf(org.owner, org, 'Ada')

  const created = await call(
    event.create,
    { orgSlug: org.slug, event: { ...summit, title: 'Afterparty' } },
    { context: org.owner },
  )
  await publish(org.owner, org.slug, created)
  const afterparty = { slug: org.slug, code: created.shortCode }
  await register(await signedInPerson('Dee'), afterparty.code)
  await checkInSeatOf(org.owner, afterparty, 'Dee')

  const other = await orgWithPublishedEvent()
  await register(await signedInPerson('Eve'), other.code)
  await checkInSeatOf(other.owner, other, 'Eve')

  return { org, other }
}

describe('event.attendance', () => {
  it.each(
    refusals(null),
  )('shows %s the Event-wide totals, or refuses with %s', async (caller, refusal) => {
    const { org } = await doorList()
    const context = await contextOf(caller, org)

    const totals = attendanceOf(context, org)

    if (refusal) await expect(totals).rejects.toMatchObject({ code: refusal })
    else expect(await totals).toEqual({ checkedIn: 1, active: 2 })
  })

  it('shows zero of zero for an Event nobody registered for', async () => {
    const org = await orgWithPublishedEvent()

    expect(await attendanceOf(org.owner, org)).toEqual({ checkedIn: 0, active: 0 })
  })

  it("doesn't find another Org's Event under the Member's own Org", async () => {
    const { org, other } = await doorList()

    await expect(
      attendanceOf(other.owner, { slug: other.slug, code: org.code }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})

describe('event.listRegistrations by attendance', () => {
  it.each([
    [undefined, undefined, ['Ada', 'Bo', 'Cy', 'Pia']],
    ['checked_in', undefined, ['Ada']],
    ['not_checked_in', undefined, ['Bo']],
    ['checked_in', 'bo', []],
    ['not_checked_in', 'BO', ['Bo']],
  ] as const)('lists %s seats matching %j across pages: %j', async (attendance, search, expected) => {
    const { org } = await doorList()

    expect(await namesListed(org.owner, org, attendance, search)).toEqual(expected)
  })
})
