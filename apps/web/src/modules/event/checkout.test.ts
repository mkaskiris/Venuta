import { call } from '@orpc/server'
import { InMemoryMailer } from '@venuta/core/testing'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { emailOf, personByEmail, sentTo, signedInPerson } from '#/testing/auth'
import { buy, cancelEvent, orgWithPaidTicketType, register, ticketTypesOf } from '#/testing/event'
import { checkoutCompleted, checkoutExpired, deliverStripeWebhook } from '#/testing/payments'
import { event } from './event.router'

type PaidOrg = Awaited<ReturnType<typeof orgWithPaidTicketType>>

/** The Event's Orders, Registrations and payments, and its paid Ticket Type's registered count. */
async function salesOf(org: PaidOrg) {
  const db = org.owner.getDb()
  const orders = await db.select().from(schema.order).where(eq(schema.order.eventId, org.id))
  const registrations = await db
    .select()
    .from(schema.registration)
    .where(eq(schema.registration.eventId, org.id))
  const payments = await db
    .select()
    .from(schema.payment)
    .where(eq(schema.payment.organizationId, org.orgId))
  const paid = (await ticketTypesOf(org.owner, org.id)).find(
    (ticketType) => ticketType.id === org.paidTicketTypeId,
  )
  return { orders, registrations, payments, registeredCount: paid?.registeredCount }
}

function viewOf(context: ORPCContext, code: string) {
  return call(event.getPublished, { code }, { context })
}

describe('choosing a paid Ticket Type', () => {
  it('holds the place through a pending Order, Registration and payment, and answers a 30-minute Stripe Checkout on the Org’s account', async () => {
    const org = await orgWithPaidTicketType()
    const buyer = { ...(await signedInPerson('Buyer')), mailer: new InMemoryMailer() }
    const email = await emailOf(buyer)
    const person = await personByEmail(buyer.getDb(), email)
    const before = Date.now()

    const checkout = await buy(buyer, org)

    expect(checkout).toMatchObject({
      accountId: org.accountId,
      item: { name: 'Tech Summit: VIP', priceCents: 12100, vatRateBp: 2100 },
      currency: 'EUR',
      buyerEmail: email,
      returnUrl: `http://localhost:3000/events/${org.eventSlug}`,
    })
    const expiresIn = checkout.expiresAt.getTime() - before
    expect(expiresIn).toBeGreaterThanOrEqual(30 * 60_000)
    expect(expiresIn).toBeLessThan(31 * 60_000)
    const sales = await salesOf(org)
    expect(sales).toEqual({
      orders: [
        expect.objectContaining({
          id: checkout.orderId,
          personId: person?.id,
          totalCents: 12100,
          currency: 'EUR',
          status: 'pending',
        }),
      ],
      registrations: [
        expect.objectContaining({
          orderId: checkout.orderId,
          ticketTypeId: org.paidTicketTypeId,
          personId: person?.id,
          status: 'pending',
          priceCents: 12100,
          vatRateBp: 2100,
          vatAmountCents: 2100,
        }),
      ],
      payments: [
        expect.objectContaining({
          orderId: checkout.orderId,
          provider: 'stripe',
          providerAccountId: org.accountId,
          providerCheckoutId: checkout.checkoutId,
          providerPaymentId: null,
          providerInvoiceId: null,
          amountCents: 12100,
          currency: 'EUR',
          status: 'pending',
        }),
      ],
      registeredCount: 1,
    })
    expect(buyer.mailer.sent).toEqual([])
  })

  it('refuses a sold-out Ticket Type with SOLD_OUT before Stripe is called, counting a pending place as taken', async () => {
    const org = await orgWithPaidTicketType({ capacity: 1 })
    await buy(await signedInPerson('First'), org)
    const late = { ...(await signedInPerson('Late')), payments: org.payments }

    await expect(register(late, org.code, org.paidTicketTypeId)).rejects.toMatchObject({
      code: 'SOLD_OUT',
      defined: true,
    })
    expect(org.payments.checkouts).toHaveLength(1)
    expect((await salesOf(org)).registrations).toHaveLength(1)
  })

  it('refuses a Person with a pending Registration with ALREADY_REGISTERED', async () => {
    const org = await orgWithPaidTicketType()
    const buyer = await signedInPerson('Buyer')
    await buy(buyer, org)

    await expect(
      register({ ...buyer, payments: org.payments }, org.code, org.ticketTypeId),
    ).rejects.toMatchObject({ code: 'ALREADY_REGISTERED' })
    expect(org.payments.checkouts).toHaveLength(1)
  })

  it('cancels the pending rows and frees the place when Stripe refuses the Checkout, failing with a generic error', async () => {
    const org = await orgWithPaidTicketType({ capacity: 1 })
    const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }
    org.payments.failCheckouts()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    // Not a declared error, so the client shows its generic message.
    await expect(register(buyer, org.code, org.paidTicketTypeId)).rejects.toThrow(
      'Stripe refused the Checkout Session',
    )

    log.mockRestore()
    const sales = await salesOf(org)
    expect(sales).toMatchObject({
      orders: [{ status: 'cancelled' }],
      registrations: [{ status: 'cancelled' }],
      payments: [{ status: 'cancelled', providerCheckoutId: null }],
      registeredCount: 0,
    })
    expect((await viewOf(buyer, org.code)).event.soldOut).toBe(false)
  })

  it.each([
    'restricted',
    'onboarding_incomplete',
  ] as const)('refuses with ORGANIZER_CANNOT_TAKE_PAYMENTS and frees the place when the Org’s Stripe account is %s', async (state) => {
    const org = await orgWithPaidTicketType({ capacity: 1 })
    org.payments.update(org.accountId, { state })
    const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }

    await expect(register(buyer, org.code, org.paidTicketTypeId)).rejects.toMatchObject({
      code: 'ORGANIZER_CANNOT_TAKE_PAYMENTS',
      defined: true,
      message: "This organizer can't take payments right now.",
    })
    expect(org.payments.checkouts).toEqual([])
    expect(await salesOf(org)).toMatchObject({
      orders: [{ status: 'cancelled' }],
      registrations: [{ status: 'cancelled' }],
      payments: [{ status: 'cancelled', providerCheckoutId: null }],
      registeredCount: 0,
    })
    expect((await viewOf(buyer, org.code)).event.soldOut).toBe(false)
  })

  it('refuses with ORGANIZER_CANNOT_TAKE_PAYMENTS when Stripe no longer has the Org’s account', async () => {
    const org = await orgWithPaidTicketType({ capacity: 1 })
    org.payments.accounts.delete(org.accountId)
    const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }

    await expect(register(buyer, org.code, org.paidTicketTypeId)).rejects.toMatchObject({
      code: 'ORGANIZER_CANNOT_TAKE_PAYMENTS',
    })
    expect(await salesOf(org)).toMatchObject({ registeredCount: 0 })
  })

  it('refuses with ORGANIZER_CANNOT_TAKE_PAYMENTS, holding no place, when a paid Ticket Type is on sale while the Org’s Stripe is disconnected', async () => {
    const org = await orgWithPaidTicketType({ capacity: 1 })
    // The VEN-58 race: disconnect and pricing a Ticket Type above 0 at once can leave this state.
    await org.owner
      .getDb()
      .update(schema.organization)
      .set({ paymentConnectedAt: null })
      .where(eq(schema.organization.id, org.orgId))
    const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }

    await expect(register(buyer, org.code, org.paidTicketTypeId)).rejects.toMatchObject({
      code: 'ORGANIZER_CANNOT_TAKE_PAYMENTS',
      defined: true,
    })
    expect(org.payments.checkouts).toEqual([])
    expect(await salesOf(org)).toMatchObject({
      orders: [],
      registrations: [],
      payments: [],
      registeredCount: 0,
    })
  })

  it('shows a pending Registration in the attendee list as pending, not cancelled', async () => {
    const org = await orgWithPaidTicketType()
    await buy(await signedInPerson('Buyer'), org)

    const { items } = await call(
      event.listRegistrations,
      { orgSlug: org.slug, code: org.code },
      { context: org.owner },
    )

    expect(items).toMatchObject([{ name: 'Buyer', status: 'pending' }])
  })
})

describe('the Stripe webhook', () => {
  /** An Org's paid Ticket Type that the buyer chose, and the Checkout they pay on. */
  async function bought() {
    const org = await orgWithPaidTicketType()
    const buyer = await signedInPerson('Buyer')
    const checkout = await buy(buyer, org)
    return { org, buyer, checkout, mailer: new InMemoryMailer() }
  }

  it('completes a paid Checkout: Order completed, payment succeeded, Registration active, and emails the buyer once', async () => {
    const { org, buyer, checkout, mailer } = await bought()
    const delivery = checkoutCompleted(org.accountId, checkout.checkoutId, {
      paymentId: 'pi_paid',
      invoiceId: 'in_paid',
    })

    const first = await deliverStripeWebhook(delivery, mailer)
    const repeat = await deliverStripeWebhook(delivery, mailer)

    expect([first.status, repeat.status]).toEqual([200, 200])
    expect(await salesOf(org)).toMatchObject({
      orders: [{ status: 'completed' }],
      registrations: [{ status: 'active' }],
      payments: [
        { status: 'succeeded', providerPaymentId: 'pi_paid', providerInvoiceId: 'in_paid' },
      ],
      registeredCount: 1,
    })
    const [sent, ...more] = sentTo(mailer, await emailOf(buyer))
    expect(more).toEqual([])
    expect(sent?.subject).toBe("You're registered for Tech Summit")
    expect(sent?.text).toContain('help@acme.example')
    expect((await viewOf(buyer, org.code)).viewer).toMatchObject({ registered: true })
  })

  it('gives the seat back when the Checkout expires: Order and Registration cancelled, payment expired', async () => {
    const org = await orgWithPaidTicketType({ capacity: 1 })
    const buyer = await signedInPerson('Buyer')
    const checkout = await buy(buyer, org)
    const mailer = new InMemoryMailer()
    const delivery = checkoutExpired(org.accountId, checkout.checkoutId)

    const first = await deliverStripeWebhook(delivery, mailer)
    const repeat = await deliverStripeWebhook(delivery, mailer)

    expect([first.status, repeat.status]).toEqual([200, 200])
    expect(await salesOf(org)).toMatchObject({
      orders: [{ status: 'cancelled' }],
      registrations: [{ status: 'cancelled' }],
      payments: [{ status: 'expired', providerPaymentId: null }],
      registeredCount: 0,
    })
    expect(mailer.sent).toEqual([])
    expect((await viewOf(buyer, org.code)).event.soldOut).toBe(false)
    await buy(await signedInPerson('Next'), org)
  })

  it.each([
    ['completion, then a late expiry', 'completed', 'expired'],
    ['expiry, then a late completion', 'expired', 'completed'],
  ] as const)('keeps whichever lands first for %s', async (_, first, late) => {
    const { org, checkout, mailer } = await bought()
    const deliveries = {
      completed: checkoutCompleted(org.accountId, checkout.checkoutId),
      expired: checkoutExpired(org.accountId, checkout.checkoutId),
    }

    await deliverStripeWebhook(deliveries[first], mailer)
    const before = await salesOf(org)
    const sentBefore = mailer.sent.length
    await deliverStripeWebhook(deliveries[late], mailer)

    expect(await salesOf(org)).toEqual(before)
    expect(before.payments).toMatchObject([
      { status: first === 'completed' ? 'succeeded' : 'expired' },
    ])
    expect(mailer.sent).toHaveLength(sentBefore)
  })

  it('counts the seat exactly once when completion and expiry arrive together', async () => {
    const { org, checkout, mailer } = await bought()

    await Promise.all([
      deliverStripeWebhook(checkoutCompleted(org.accountId, checkout.checkoutId), mailer),
      deliverStripeWebhook(checkoutExpired(org.accountId, checkout.checkoutId), mailer),
    ])

    const sales = await salesOf(org)
    const outcomes = {
      succeeded: { order: 'completed', registration: 'active', registeredCount: 1 },
      expired: { order: 'cancelled', registration: 'cancelled', registeredCount: 0 },
    }
    const won = sales.payments[0]?.status
    expect(won === 'succeeded' || won === 'expired').toBe(true)
    const outcome = outcomes[won as keyof typeof outcomes]
    expect(sales).toMatchObject({
      orders: [{ status: outcome.order }],
      registrations: [{ status: outcome.registration }],
      registeredCount: outcome.registeredCount,
    })
  })

  it.each([
    ['names the Checkout on another Stripe account', 'acct_someone_else', undefined],
    ['is signed with another secret', undefined, 'whsec_someone_else'],
  ])('changes nothing and sends nothing for a delivery that %s', async (_, account, secret) => {
    const { org, checkout, mailer } = await bought()
    for (const delivery of [
      checkoutCompleted(account ?? org.accountId, checkout.checkoutId),
      checkoutExpired(account ?? org.accountId, checkout.checkoutId),
    ]) {
      const response = await deliverStripeWebhook(delivery, mailer, secret)
      expect(response.status).toBe(secret ? 400 : 200)
    }

    expect(await salesOf(org)).toMatchObject({
      orders: [{ status: 'pending' }],
      registrations: [{ status: 'pending' }],
      payments: [{ status: 'pending', providerPaymentId: null }],
    })
    expect(mailer.sent).toEqual([])
  })

  it('records the payment but leaves the Registration cancelled, sending nothing, when the Event was cancelled first', async () => {
    const { org, checkout, mailer } = await bought()
    await cancelEvent(org.owner, org, org.current.version)

    await deliverStripeWebhook(checkoutCompleted(org.accountId, checkout.checkoutId), mailer)

    expect(await salesOf(org)).toMatchObject({
      orders: [{ status: 'completed' }],
      registrations: [{ status: 'cancelled' }],
      payments: [{ status: 'succeeded' }],
      registeredCount: 0,
    })
    expect(mailer.sent).toEqual([])
  })
})
