import { randomUUID } from 'node:crypto'
import { call } from '@orpc/server'
import type { EmailMessage } from '@venuta/core'
import { InMemoryMailer } from '@venuta/core/testing'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import {
  createTestAuth,
  emailOf,
  newSignUp,
  onOwnConnection,
  sentTo,
  signedInPerson,
  signUpVerifiedAndSignIn,
  testContext,
} from '#/testing/auth'
import { isolateDatabase } from '#/testing/db'
import {
  buy,
  cancelTicket,
  orderNamedTickets,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  type PublishedOrg,
  placeOrder,
  wholeEvent,
} from '#/testing/event'
import { checkoutCompleted, deliverStripeWebhook } from '#/testing/payments'
import { event } from './event.router'

// One test moves the clock.
isolateDatabase()

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const newGuest = () => ({ name: 'Grace', email: `grace-${randomUUID()}@example.com` })
type Guest = ReturnType<typeof newGuest>

const namedEvent = () => orgWithPublishedEvent({ namedTickets: true })

/** A Buyer whose emails go to `mailer`, also the ones their Orders send to guests. */
async function newBuyer(name = 'Ada') {
  const mailer = new InMemoryMailer()
  return { ...(await signedInPerson(name)), mailer }
}

const order = (buyer: ORPCContext, org: PublishedOrg, attendees: Guest[]) =>
  orderNamedTickets({ ...org, owner: buyer }, attendees)

function ticketsAt(org: PublishedOrg) {
  return org.owner
    .getDb()
    .select()
    .from(schema.registration)
    .where(eq(schema.registration.eventId, org.id))
    .orderBy(schema.registration.createdAt, schema.registration.id)
}

/** Orders a ticket for `guest` and cancels it, `times` times. */
async function orderAndCancel(buyer: ORPCContext, org: PublishedOrg, guest: Guest, times: number) {
  for (let round = 0; round < times; round++) {
    await order(buyer, org, [guest])
    const active = (await ticketsAt(org)).find(({ status }) => status === 'active')
    if (!active) throw new Error('No active ticket')
    await cancelTicket(buyer, org.code, active.id)
  }
}

/** A guest whose address has had as many guest ticket emails as it may within an hour. */
async function guestAtLimit() {
  const guest = newGuest()
  await orderAndCancel(await newBuyer(), await namedEvent(), guest, 5)
  return guest
}

/** A Buyer's ticket at an Event that asks for no names, still unnamed. */
async function unnamedTicket() {
  const org = await orgWithPublishedEvent()
  const buyer = await newBuyer()
  const tickets = [{ ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 2 }]
  await placeOrder(buyer, { code: org.code, tickets })
  buyer.mailer.clear()
  const ticket = (await ticketsAt(org)).find(({ attendeeEmail }) => !attendeeEmail)
  if (!ticket) throw new Error('No unnamed ticket')
  return { org, buyer, ticket }
}

function edit(
  buyer: ORPCContext,
  org: PublishedOrg,
  { id, version }: { id: string; version: number },
  attendee: Guest,
) {
  return call(
    event.editTicket,
    { code: org.code, registrationId: id, version, attendee, answers: [] },
    { context: buyer },
  )
}

const refusedFor = (ticket: number) => ({
  code: 'GUEST_EMAIL_LIMIT',
  defined: true,
  status: 429,
  message: expect.stringMatching(new RegExp(`^Ticket ${ticket}\\b.*Try again later`)),
  data: { ticket },
})

describe('the limit on guest ticket emails to one address', () => {
  it('refuses ordering and cancelling the same ticket over and over', async () => {
    const org = await namedEvent()
    const buyer = await newBuyer()
    const guest = newGuest()
    await orderAndCancel(buyer, org, guest, 5)

    await expect(order(buyer, org, [guest])).rejects.toMatchObject(refusedFor(1))
    // Each of the 5 tickets sent the guest their ticket, then that it was cancelled.
    expect(sentTo(buyer.mailer, guest.email)).toHaveLength(10)
  })

  it('refuses another Buyer at another Org, in any letter case, saving and emailing nothing', async () => {
    const guest = await guestAtLimit()
    const org = await namedEvent()
    const buyer = await newBuyer('Bob')
    const attendees = [
      { name: 'Bob', email: await emailOf(buyer) },
      newGuest(),
      { ...guest, email: guest.email.toUpperCase() },
    ]

    await expect(order(buyer, org, attendees)).rejects.toMatchObject(refusedFor(3))
    expect(await ticketsAt(org)).toEqual([])
    expect(buyer.mailer.sent).toEqual([])
  })

  it('counts each ticket of one Order, so a sixth for the same guest is refused', async () => {
    const org = await namedEvent()
    const buyer = await newBuyer()
    const guest = newGuest()
    const me = { name: 'Ada', email: await emailOf(buyer) }

    await expect(order(buyer, org, [me, ...Array(6).fill(guest)])).rejects.toMatchObject(
      refusedFor(2),
    )
    expect(await ticketsAt(org)).toEqual([])
    // The Buyer's own tickets have no limit: their codes come in one confirmation.
    await order(buyer, org, [...Array(5).fill(me), ...Array(5).fill(guest)])
    expect(sentTo(buyer.mailer, guest.email)).toHaveLength(5)
    expect(sentTo(buyer.mailer, me.email)).toHaveLength(1)
  })

  it('counts naming a ticket, and refuses it at the limit, leaving the ticket as it was', async () => {
    const guest = newGuest()
    await orderAndCancel(await newBuyer(), await namedEvent(), guest, 4)
    const { org, buyer, ticket } = await unnamedTicket()
    await edit(buyer, org, ticket, guest)
    expect(sentTo(buyer.mailer, guest.email)).toHaveLength(1)

    const other = await unnamedTicket()
    await expect(
      edit(other.buyer, other.org, other.ticket, { ...guest, email: guest.email.toUpperCase() }),
    ).rejects.toMatchObject({
      code: 'GUEST_EMAIL_LIMIT',
      defined: true,
      message: expect.stringMatching(/^This ticket.*Try again later/),
    })
    expect(await ticketsAt(other.org)).toContainEqual(other.ticket)
    expect(other.buyer.mailer.sent).toEqual([])
    await expect(order(await newBuyer(), await namedEvent(), [guest])).rejects.toMatchObject(
      refusedFor(1),
    )
  })

  it('refuses changing a ticket to an address at the limit, but still changes the name of one', async () => {
    const guest = newGuest()
    await orderAndCancel(await newBuyer(), await namedEvent(), guest, 4)
    const org = await namedEvent()
    const buyer = await newBuyer()
    const lin = newGuest()
    await order(buyer, org, [guest, lin])
    const tickets = await ticketsAt(org)
    const ticketOf = ({ email }: Guest) => {
      const found = tickets.find(({ attendeeEmail }) => attendeeEmail === email)
      if (!found) throw new Error(`No ticket for ${email}`)
      return found
    }

    await edit(buyer, org, ticketOf(guest), { ...guest, name: 'Grace Hopper' })
    expect(await ticketsAt(org)).toContainEqual(
      expect.objectContaining({ attendeeEmail: guest.email, attendeeName: 'Grace Hopper' }),
    )

    const elsewhere = await namedEvent()
    await order(buyer, elsewhere, [lin])
    const [ticket] = await ticketsAt(elsewhere)
    if (!ticket) throw new Error('No ticket')
    await expect(edit(buyer, elsewhere, ticket, guest)).rejects.toMatchObject({
      code: 'GUEST_EMAIL_LIMIT',
    })
    expect(await ticketsAt(elsewhere)).toEqual([ticket])
  })

  it('refuses a paid Order before Checkout, and leaves one already started as it was', async () => {
    const guest = newGuest()
    const flood = await namedEvent()
    const flooder = await newBuyer()
    await orderAndCancel(flooder, flood, guest, 4)
    const org = await orgWithPaidTicketType({ namedTickets: true })
    const buyer = { ...(await newBuyer()), payments: org.payments }
    const tickets = [
      { ticketTypeId: org.paidTicketTypeId, admits: wholeEvent, quantity: 1, attendees: [guest] },
    ]
    const started = await buy(buyer, org, { tickets })
    await orderAndCancel(flooder, flood, guest, 1)

    const other = { ...(await newBuyer('Bob')), payments: org.payments }
    const elsewhere = await orgWithPaidTicketType({ namedTickets: true })
    await expect(
      placeOrder(
        { ...other, payments: elsewhere.payments },
        {
          code: elsewhere.code,
          tickets: [
            {
              ticketTypeId: elsewhere.paidTicketTypeId,
              admits: wholeEvent,
              quantity: 1,
              attendees: [guest],
            },
          ],
        },
      ),
    ).rejects.toMatchObject(refusedFor(1))
    expect(elsewhere.payments.checkouts).toEqual([])
    expect(await ticketsAt(elsewhere)).toEqual([])

    await expect(
      call(event.startCheckoutAgain, { code: org.code }, { context: buyer }),
    ).rejects.toMatchObject(refusedFor(1))
    expect(org.payments.checkouts).toMatchObject([{ status: 'open' }])

    await deliverStripeWebhook(checkoutCompleted(org.accountId, started.checkoutId), buyer.mailer)
    expect(sentTo(buyer.mailer, guest.email)).toHaveLength(1)
  })

  it('counts the email a paid Order sends its guest', async () => {
    const guest = newGuest()
    await orderAndCancel(await newBuyer(), await namedEvent(), guest, 4)
    const org = await orgWithPaidTicketType({ namedTickets: true })
    const buyer = await newBuyer()
    const tickets = [
      { ticketTypeId: org.paidTicketTypeId, admits: wholeEvent, quantity: 1, attendees: [guest] },
    ]
    const { checkoutId } = await buy(buyer, org, { tickets })
    await deliverStripeWebhook(checkoutCompleted(org.accountId, checkoutId), buyer.mailer)

    await expect(order(buyer, await namedEvent(), [guest])).rejects.toMatchObject(refusedFor(1))
  })

  it.each([
    'order',
    'edit',
  ] as const)('lets only one of two take the last email at once, by %s', async (by) => {
    const guest = newGuest()
    await orderAndCancel(await newBuyer(), await namedEvent(), guest, 4)
    const race = async () => {
      if (by === 'edit') {
        const { org, buyer, ticket } = await unnamedTicket()
        return { buyer, run: (context: ORPCContext) => edit(context, org, ticket, guest) }
      }
      const [org, buyer] = [await namedEvent(), await newBuyer()]
      return { buyer, run: (context: ORPCContext) => order(context, org, [guest]) }
    }
    const [first, second] = [await race(), await race()]

    const results = await Promise.allSettled([
      first.run(first.buyer),
      second.run(onOwnConnection(second.buyer)),
    ])

    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
    expect(results.find(({ status }) => status === 'rejected')).toMatchObject({
      reason: { code: 'GUEST_EMAIL_LIMIT' },
    })
    expect([first, second].flatMap(({ buyer }) => sentTo(buyer.mailer, guest.email))).toHaveLength(
      1,
    )
  })

  it('does not count a send that fails', async () => {
    const guest = newGuest()
    const failing = await newBuyer()
    failing.mailer.failFor(guest.email)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await orderAndCancel(failing, await namedEvent(), guest, 5)
    const buyer = await newBuyer()

    await order(buyer, await namedEvent(), [guest])

    expect(sentTo(buyer.mailer, guest.email)).toHaveLength(1)
  })

  it('takes back the count of the email that failed, not of a later one that was sent', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2030-01-01T10:00:00Z') })
    const guest = newGuest()
    const later = await newBuyer('Bob')
    const laterOrg = await namedEvent()
    const failing = await newBuyer()
    // While the first Order's email fails, another one's is sent.
    const mailer = new (class extends InMemoryMailer {
      override async send(message: EmailMessage) {
        if (message.to[0]?.email !== guest.email) return super.send(message)
        vi.setSystemTime(new Date('2030-01-01T10:10:00Z'))
        await order(later, laterOrg, [guest])
        throw new Error('Mailer unavailable')
      }
    })()
    await order({ ...failing, mailer }, await namedEvent(), [guest])
    expect(sentTo(later.mailer, guest.email)).toHaveLength(1)
    await orderAndCancel(await newBuyer(), await namedEvent(), guest, 4)

    vi.setSystemTime(new Date('2030-01-01T11:05:00Z'))
    await expect(order(await newBuyer(), await namedEvent(), [guest])).rejects.toMatchObject(
      refusedFor(1),
    )
  })

  it('emails the address again an hour after the oldest of the 5', async () => {
    const start = new Date('2030-01-01T10:00:00Z')
    vi.useFakeTimers({ toFake: ['Date'], now: start })
    const guest = newGuest()
    const org = await namedEvent()
    const buyer = await newBuyer()
    await orderAndCancel(buyer, org, guest, 1)
    vi.setSystemTime(new Date('2030-01-01T10:30:00Z'))
    await orderAndCancel(buyer, org, guest, 4)
    vi.setSystemTime(new Date('2030-01-01T10:59:59Z'))
    await expect(order(buyer, org, [guest])).rejects.toMatchObject(refusedFor(1))

    vi.setSystemTime(new Date('2030-01-01T11:00:00Z'))
    await orderAndCancel(buyer, org, guest, 1)
    await expect(order(buyer, org, [guest])).rejects.toMatchObject(refusedFor(1))
  })

  it('still sends a new code on claim, and a Buyer the emails about their own tickets', async () => {
    const input = newSignUp('Grace')
    const guest = { name: input.name, email: input.email }
    await orderAndCancel(await newBuyer(), await namedEvent(), guest, 4)
    await order(await newBuyer(), await namedEvent(), [guest])

    const services = createTestAuth()
    const headers = await signUpVerifiedAndSignIn(services.auth, services.mailer, input)
    const claims = sentTo(services.mailer, guest.email).filter(({ subject }) =>
      subject.includes('Tech Summit'),
    )
    expect(claims).toHaveLength(1)

    services.mailer.clear()
    const context = testContext(services, headers)
    await order(context, await namedEvent(), [guest])
    expect(sentTo(services.mailer, guest.email)).toHaveLength(1)
  })
})
