import { call } from '@orpc/server'
import { InMemoryMailer } from '@venuta/core/testing'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { signedInPerson } from '#/testing/auth'
import {
  buy,
  moveEvent,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  past,
  register,
  setSales,
  ticketTypesOf,
  wholeEvent,
} from '#/testing/event'
import { checkoutCompleted, deliverStripeWebhook } from '#/testing/payments'
import { event } from './event.router'

type PaidOrg = Awaited<ReturnType<typeof orgWithPaidTicketType>>

const ended = { salesEndAt: new Date('2026-01-01T00:00:00Z') }
// 10:00 in Athens, where the Event is.
const notStarted = { salesStartAt: new Date('2099-03-05T08:00:00Z') }

const refusals = [
  {
    when: 'before the start',
    period: notStarted,
    code: 'TICKET_SALES_NOT_STARTED',
    message: 'VIP goes on sale on Thursday 5 March at 10:00.',
  },
  {
    when: 'after the end',
    period: ended,
    code: 'TICKET_SALES_ENDED',
    message: 'Sales of VIP have ended.',
  },
]

const registrationsOf = (org: PaidOrg) =>
  org.owner
    .getDb()
    .select()
    .from(schema.registration)
    .where(eq(schema.registration.eventId, org.id))

/** Someone with an unpaid Checkout for the Org's one VIP place. */
async function leftUnpaid() {
  const org = await orgWithPaidTicketType({ capacity: 1 })
  const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }
  const checkout = await buy(buyer, org)
  return { org, buyer, checkout }
}

describe('an Order outside the sale period', () => {
  it.each(refusals)('$when is refused with $code, reserving nothing', async ({
    period,
    code,
    message,
  }) => {
    const org = await orgWithPaidTicketType()
    await setSales(org.owner, org.paidTicketTypeId, period)
    // One ticket on sale beside it doesn't let the Order through.
    const tickets = [org.ticketTypeId, org.paidTicketTypeId].map((ticketTypeId) => ({
      ticketTypeId,
      admits: wholeEvent,
      quantity: 1,
    }))

    await expect(buy(await signedInPerson('Buyer'), org, { tickets })).rejects.toMatchObject({
      code,
      message,
      defined: true,
    })

    expect(await registrationsOf(org)).toEqual([])
    expect(org.payments.checkouts).toEqual([])
    expect(await ticketTypesOf(org.owner, org.id)).toMatchObject([
      { registeredCount: 0 },
      { registeredCount: 0 },
    ])
  })

  it('leaves the other Ticket Types on sale', async () => {
    const org = await orgWithPaidTicketType()
    await setSales(org.owner, org.paidTicketTypeId, ended)

    await expect(
      register(await signedInPerson('Ada'), org.code, org.ticketTypeId),
    ).resolves.toEqual({ checkoutUrl: null })
  })
})

describe('a Checkout opened while its tickets were on sale', () => {
  it('can still be paid after sales end', async () => {
    const { org, checkout } = await leftUnpaid()
    await setSales(org.owner, org.paidTicketTypeId, ended)

    await deliverStripeWebhook(
      checkoutCompleted(org.accountId, checkout.checkoutId),
      new InMemoryMailer(),
    )

    expect(await registrationsOf(org)).toMatchObject([{ status: 'active' }])
  })

  it.each(refusals)('$when is not started again, and keeps its places', async ({
    period,
    code,
    message,
  }) => {
    const { org, buyer } = await leftUnpaid()
    const held = await registrationsOf(org)
    await setSales(org.owner, org.paidTicketTypeId, period)

    await expect(
      call(event.startCheckoutAgain, { code: org.code }, { context: buyer }),
    ).rejects.toMatchObject({ code, message, defined: true })

    expect(org.payments.checkouts).toMatchObject([{ status: 'open' }])
    expect(await registrationsOf(org)).toEqual(held)
    expect(held).toMatchObject([{ status: 'pending' }])
  })

  it('is started again when only a Ticket Type it doesn’t hold has ended', async () => {
    const { org, buyer } = await leftUnpaid()
    await setSales(org.owner, org.ticketTypeId, ended)

    await call(event.startCheckoutAgain, { code: org.code }, { context: buyer })

    expect(org.payments.checkouts).toMatchObject([{ status: 'expired' }, { status: 'open' }])
  })
})

describe('My tickets', () => {
  it.each([
    ['on sale', {}, true],
    ['not on sale yet', notStarted, false],
    ['no longer on sale', ended, false],
  ])('says whether more can be bought when its Ticket Type is %s', async (_, period, onSale) => {
    const org = await orgWithPublishedEvent()
    const ada = await signedInPerson('Ada')
    await register(ada, org.code)
    await setSales(org.owner, org.ticketTypeId, { salesStartAt: null, ...period })

    const page = await call(event.getTickets, { code: org.code }, { context: ada })

    expect(page.event).toMatchObject({ onSale })
  })
})

describe('the public Event', () => {
  const view = async (code: string) =>
    (await call(event.getPublished, { code }, { context: await signedInPerson('Ada') })).event

  it('says when each Ticket Type is on sale, but not when its sales will end', async () => {
    const org = await orgWithPaidTicketType({ capacity: 5 })
    await setSales(org.owner, org.ticketTypeId, { salesEndAt: new Date('2099-01-01T00:00:00Z') })
    await setSales(org.owner, org.paidTicketTypeId, notStarted)

    const shown = await view(org.code)

    const scheduled = { state: 'scheduled', startsAt: notStarted.salesStartAt }
    expect(shown.sales).toEqual({ state: 'on_sale' })
    expect(shown.ticketTypes.map(({ sales }) => sales)).toEqual([{ state: 'on_sale' }, scheduled])
    expect(shown.ticketTypes[0]).not.toHaveProperty('salesEndAt')
  })

  it('has ended sales once it ends, whatever the end of sales says', async () => {
    const org = await orgWithPublishedEvent()
    await setSales(org.owner, org.ticketTypeId, { salesEndAt: new Date('2099-01-01T00:00:00Z') })
    await moveEvent(org.owner, org.id, past)

    expect((await view(org.code)).sales).toEqual({ state: 'ended' })
  })
})
