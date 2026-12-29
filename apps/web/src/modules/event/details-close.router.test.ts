import { call } from '@orpc/server'
import type { TicketAnswer } from '@venuta/core/rules'
import { describe, expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import {
  contextOf,
  createTestAuth,
  emailOf,
  newSignUp,
  ownedOrg,
  refusals,
  signedInPerson,
  signUpVerifiedAndSignIn,
  testContext,
} from '#/testing/auth'
import {
  addPresetQuestion,
  cancelEvent,
  cancelTicket,
  closeDetails,
  inThreeDays,
  markCheckedIn,
  moveEvent,
  orgWithPublishedEvent,
  type PublishedOrg,
  past,
  summit,
  versionOf,
} from '#/testing/event'
import { guestEmail, guestNamed } from '#/testing/guests'
import { event } from './event.router'

type Org = Pick<PublishedOrg, 'owner' | 'slug' | 'code' | 'id'>

function set(context: ORPCContext, org: Org, version: number, daysBefore: number | null) {
  return call(
    event.setDetailsClose,
    { orgSlug: org.slug, code: org.code, version, daysBefore },
    { context },
  )
}

describe('event.setDetailsClose', () => {
  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithPublishedEvent()
    const context = await contextOf(caller, org)
    const opened = await versionOf(org)

    if (refusal) {
      await expect(set(context, org, opened, 7)).rejects.toMatchObject({ code: refusal })
      const { version } = await closeDetails(org, 7)
      await expect(set(context, org, version, null)).rejects.toMatchObject({ code: refusal })
      const read = call(event.get, { orgSlug: org.slug, code: org.code }, { context })
      if (caller === 'staff')
        await expect(read).resolves.toMatchObject({ detailsCloseDaysBefore: 7 })
      else await expect(read).rejects.toMatchObject({ code: refusal })
      return
    }
    const closing = await set(context, org, opened, 90)
    expect(closing.detailsCloseDaysBefore).toBe(90)
    const sooner = await set(context, org, closing.version, 1)
    expect(sooner.detailsCloseDaysBefore).toBe(1)
    const cleared = await set(context, org, sooner.version, null)
    expect(cleared.detailsCloseDaysBefore).toBeNull()
  })

  it("answers another Org's owner as if the Event weren't there", async () => {
    const org = await orgWithPublishedEvent()
    const other = await ownedOrg()

    await expect(
      set(other.owner, { ...org, slug: other.slug }, await versionOf(org), 7),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it.each([0, 91, 1.5])('refuses %s days', async (days) => {
    const org = await orgWithPublishedEvent()

    await expect(set(org.owner, org, await versionOf(org), days)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    })
  })

  it('is an edit of the Event: the second of two from the same version is refused', async () => {
    const org = await orgWithPublishedEvent()
    const opened = await versionOf(org)
    const saveDetails = (version: number) =>
      call(
        event.update,
        { orgSlug: org.slug, code: org.code, version, event: summit },
        { context: org.owner },
      )

    const { version } = await set(org.owner, org, opened, 7)

    const conflict = { code: 'EVENT_CONFLICT', defined: true }
    await expect(set(org.owner, org, opened, 3)).rejects.toMatchObject(conflict)
    await expect(saveDetails(opened)).rejects.toMatchObject(conflict)
    await expect(saveDetails(version)).resolves.toMatchObject({ detailsCloseDaysBefore: 7 })
  })

  it('is refused as Cancelled or ended before an outdated Event', async () => {
    const org = await orgWithPublishedEvent()
    const opened = await versionOf(org)
    await closeDetails(org, 7)
    const refusedWith = (code: string) =>
      expect(set(org.owner, org, opened, null)).rejects.toMatchObject({ code, defined: true })

    await moveEvent(org.owner, org.id, past)
    await refusedWith('EVENT_ENDED')

    await moveEvent(org.owner, org.id, inThreeDays())
    await cancelEvent(org.owner, org, await versionOf(org))
    await refusedWith('EVENT_CANCELLED')
  })
})

const refused = { code: 'DETAILS_CLOSED', defined: true }

const lin = guestNamed('Lin')

/**
 * An Event in 3 days that asks for dietary needs, with Ada's Order on it: her own ticket and one
 * that is Lin's when `namedTickets`, else unnamed.
 */
async function adasOrder({ namedTickets = false } = {}) {
  const org = await orgWithPublishedEvent({ namedTickets })
  await moveEvent(org.owner, org.id, inThreeDays())
  const { id: questionId } = await addPresetQuestion(org.owner, org, 'accessibility')
  const buyer = await signedInPerson('Ada')
  const answered = (text: string): TicketAnswer[] => [{ questionId, text }]
  const own = { name: 'Ada', email: await emailOf(buyer) }
  const order = (context: ORPCContext, attendees: { name: string; email: string }[]) =>
    call(
      event.register,
      {
        code: org.code,
        tickets: [
          {
            ticketTypeId: org.ticketTypeId,
            dates: null,
            quantity: attendees.length,
            answers: attendees.map(({ name }) => answered(`${name}'s`)),
            ...(namedTickets ? { attendees } : {}),
          },
        ],
      },
      { context },
    )
  await order(buyer, [own, lin])
  return { org, buyer, answered, order }
}

async function ticketsOf(context: ORPCContext, org: Org) {
  const { tickets } = await call(event.getTickets, { code: org.code }, { context })
  const own = tickets.find((ticket) => ticket.own)
  const other = tickets.find((ticket) => !ticket.own)
  return { own, other }
}

type Ticket = Awaited<ReturnType<typeof ticketsOf>>['own']

function save(
  context: ORPCContext,
  org: Org,
  ticket: Ticket,
  answers: TicketAnswer[],
  attendee?: { name: string; email: string },
) {
  if (!ticket) throw new Error('No ticket')
  const version = ticket.edit?.version ?? 0
  return call(
    event.editTicket,
    { code: org.code, registrationId: ticket.id, version, answers, attendee },
    { context },
  )
}

describe('once details close', () => {
  it.each([
    true,
    false,
  ])('a Buyer changes nothing and reads everything of theirs, named tickets %s', async (namedTickets) => {
    const { org, buyer, answered } = await adasOrder({ namedTickets })
    const before = await ticketsOf(buyer, org)
    expect(before.other).toMatchObject({ edit: { answers: answered("Lin's") }, closed: null })

    await closeDetails(org, 7)

    const max = { name: 'Max', email: guestEmail('max') }
    await expect(save(buyer, org, before.other, answered("Lin's"), max)).rejects.toMatchObject(
      refused,
    )
    await expect(save(buyer, org, before.other, answered('New'))).rejects.toMatchObject(refused)
    await expect(save(buyer, org, before.own, answered('New'))).rejects.toMatchObject(refused)
    expect(await ticketsOf(buyer, org)).toMatchObject({
      own: { edit: null, closed: { answers: answered("Ada's") } },
      other: {
        attendeeName: namedTickets ? 'Lin' : null,
        edit: null,
        closed: { email: namedTickets ? lin.email : null, answers: answered("Lin's") },
      },
    })
  })

  it('an attendee still claims their ticket, then only reads it, and its Buyer no longer does', async () => {
    const { org, buyer, answered, order } = await adasOrder({ namedTickets: true })
    const grace = newSignUp('Grace')
    await closeDetails(org, 7)
    const other = await signedInPerson('Hopper')
    await order(other, [{ name: 'Grace', email: grace.email }])
    const services = createTestAuth()
    const headers = await signUpVerifiedAndSignIn(services.auth, services.mailer, grace)
    const attendee = testContext(services, headers)

    const { own } = await ticketsOf(attendee, org)

    expect(own).toMatchObject({
      claimed: true,
      edit: null,
      closed: { email: grace.email, answers: answered("Grace's") },
    })
    await expect(save(attendee, org, own, answered('New'))).rejects.toMatchObject(refused)
    expect((await ticketsOf(other, org)).other).toMatchObject({ edit: null, closed: null })
    expect((await ticketsOf(buyer, org)).other).toMatchObject({ closed: { email: lin.email } })
  })

  it.each([
    true,
    false,
  ])('buying and cancelling go on, and what is bought is final, named tickets %s', async (namedTickets) => {
    const { org, buyer, answered, order } = await adasOrder({ namedTickets })
    await closeDetails(org, 7)
    const page = await call(event.getPublished, { code: org.code }, { context: buyer })
    expect(page.event).toMatchObject({ detailsClosed: true, detailsLastDay: expect.any(String) })
    const late = await signedInPerson('Late')
    const zoe = { name: 'Zoe', email: guestEmail('zoe') }

    await order(late, [{ name: 'Late', email: await emailOf(late) }, zoe])

    const bought = await ticketsOf(late, org)
    expect(bought.other?.closed?.answers).toEqual(answered("Zoe's"))
    await expect(save(late, org, bought.other, [], lin)).rejects.toMatchObject(refused)
    await expect(save(late, org, bought.own, answered('New'))).rejects.toMatchObject(refused)
    await cancelTicket(late, org.code, bought.other?.id ?? '')
    expect((await ticketsOf(late, org)).other).toMatchObject({ cancelled: true, closed: null })
  })

  it.each([
    true,
    false,
  ])('a Person reads the name and email of their own ticket without questions, named tickets %s', async (namedTickets) => {
    const org = await orgWithPublishedEvent({ namedTickets })
    await moveEvent(org.owner, org.id, inThreeDays())
    const buyer = await signedInPerson('Ada')
    const email = await emailOf(buyer)
    const attendees = namedTickets ? [{ name: 'Ada', email }] : undefined
    const tickets = [{ ticketTypeId: org.ticketTypeId, dates: null, quantity: 1, attendees }]
    await call(event.register, { code: org.code, tickets }, { context: buyer })
    expect((await ticketsOf(buyer, org)).own).toMatchObject({ edit: null, closed: null })

    await closeDetails(org, 7)

    expect((await ticketsOf(buyer, org)).own).toMatchObject({
      attendeeName: 'Ada',
      edit: null,
      closed: { email, answers: [] },
    })
  })

  it('a smaller number, none, or a later start opens them again', async () => {
    const { org, buyer, answered } = await adasOrder()
    const { other } = await ticketsOf(buyer, org)
    const isClosed = async () => {
      await expect(save(buyer, org, other, answered('New'))).rejects.toMatchObject(refused)
      expect((await ticketsOf(buyer, org)).other).toMatchObject({ edit: null })
    }
    const isOpen = async () =>
      save(buyer, org, (await ticketsOf(buyer, org)).other, answered('New'))

    await closeDetails(org, 7)
    await isClosed()
    await closeDetails(org, 1)
    await isOpen()
    await closeDetails(org, 7)
    await isClosed()
    await closeDetails(org, null)
    await isOpen()

    await closeDetails(org, 7)
    await isClosed()
    await call(
      event.update,
      { orgSlug: org.slug, code: org.code, version: await versionOf(org), event: summit },
      { context: org.owner },
    )
    await isOpen()
  })

  it('a checked-in ticket is refused for the closing, and read like the rest', async () => {
    const { org, buyer, answered } = await adasOrder()
    const { own } = await ticketsOf(buyer, org)
    await markCheckedIn(org.owner, own?.id ?? '')
    expect((await ticketsOf(buyer, org)).own).toMatchObject({ edit: null, closed: null })

    await closeDetails(org, 7)

    await expect(save(buyer, org, own, answered('New'))).rejects.toMatchObject(refused)
    expect((await ticketsOf(buyer, org)).own).toMatchObject({
      closed: { answers: answered("Ada's") },
    })
  })
})
