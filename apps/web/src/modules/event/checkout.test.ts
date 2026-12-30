import { call } from '@orpc/server'
import { InMemoryMailer } from '@venuta/core/testing'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import {
  contextOf,
  createTestAuth,
  emailOf,
  newSignUp,
  ownedOrg,
  personByEmail,
  refusals,
  sentTo,
  signedInPerson,
  signUpVerifiedAndSignIn,
  testContext,
} from '#/testing/auth'
import {
  alwaysOnSale,
  buy,
  cancelEvent,
  cancelOwnTicket,
  moveEvent,
  orderNamedTickets,
  orgWithPaidTicketType,
  type PublishedEventInput,
  past,
  placeOrder,
  publish,
  register,
  running,
  summit,
  ticketTypesOf,
  vip,
  wholeEvent,
} from '#/testing/event'
import { guestEmail } from '#/testing/guests'
import { setTermsUrl } from '#/testing/organization'
import {
  buyAndPay,
  buyInvoiced,
  checkoutCompleted,
  checkoutExpired,
  deliverStripeWebhook,
  refundChanged,
} from '#/testing/payments'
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

/** Leaves the paid Ticket Type on sale, as disconnecting while it is priced can (VEN-58). */
async function disconnectStripe(org: PaidOrg) {
  await org.owner
    .getDb()
    .update(schema.organization)
    .set({ paymentConnectedAt: null })
    .where(eq(schema.organization.id, org.orgId))
}

function mixedTickets(org: PaidOrg) {
  return [
    { ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 1 },
    { ticketTypeId: org.paidTicketTypeId, admits: wholeEvent, quantity: 2 },
  ]
}

const terms = 'https://acme.example/terms'

function viewOf(context: ORPCContext, code: string) {
  return call(event.getPublished, { code }, { context })
}

/** Where the money of each Order stands, as My tickets shows it to `context`. */
async function paymentsSeenBy(context: ORPCContext, org: { code: string }) {
  return (await call(event.getTickets, { code: org.code }, { context })).payments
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
      items: [{ name: 'Tech Summit: VIP', priceCents: 12100, vatRateBp: 2100 }],
      currency: 'EUR',
      buyerEmail: email,
      cancelUrl: `http://localhost:3000/events/${org.eventSlug}`,
      successUrl: `http://localhost:3000/my-tickets?event=${org.eventSlug}&orderId=${checkout.orderId}`,
      termsAgreement: null,
      needsInvoice: false,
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
          acceptedTermsUrl: null,
        }),
      ],
      registrations: [
        expect.objectContaining({
          orderId: checkout.orderId,
          ticketTypeId: org.paidTicketTypeId,
          personId: person?.id,
          attendeeName: 'Buyer',
          attendeeEmail: email,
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
    expect((await viewOf(buyer, org.code)).viewer).toEqual({
      member: false,
      hasTickets: false,
      registered: false,
      buysAgain: false,
      paymentPending: true,
      canResumeCheckout: true,
      cancelled: false,
      paid: false,
      joinLink: null,
    })
  })

  it('holds a mixed Order with one payment and one Checkout line per paid Registration', async () => {
    const org = await orgWithPaidTicketType({ capacity: 3 })
    const buyer = await signedInPerson('Buyer')
    const checkout = await buy(buyer, org, { tickets: mixedTickets(org) })

    expect(org.payments.checkouts).toHaveLength(1)
    expect(checkout.items).toEqual([
      { name: 'Tech Summit: VIP', priceCents: 12100, vatRateBp: 2100 },
      { name: 'Tech Summit: VIP', priceCents: 12100, vatRateBp: 2100 },
    ])
    const sales = await salesOf(org)
    expect(sales.orders).toMatchObject([
      { id: checkout.orderId, totalCents: 24200, status: 'pending' },
    ])
    expect(sales.payments).toMatchObject([
      { orderId: checkout.orderId, amountCents: 24200, status: 'pending' },
    ])
    expect(sales.registrations).toHaveLength(3)
    for (const row of sales.registrations) {
      expect(row).toMatchObject({ orderId: checkout.orderId, status: 'pending' })
      if (row.ticketTypeId === org.ticketTypeId) {
        expect(row).toMatchObject({ priceCents: 0, vatAmountCents: 0, attendeeName: 'Buyer' })
      } else {
        expect(row).toMatchObject({
          priceCents: 12100,
          vatRateBp: 2100,
          vatAmountCents: 2100,
          personId: null,
        })
      }
    }
    expect(await ticketTypesOf(buyer, org.id)).toMatchObject([
      { registeredCount: 1 },
      { registeredCount: 2 },
    ])
    expect((await viewOf(buyer, org.code)).viewer).toMatchObject({
      paymentPending: true,
      hasTickets: false,
    })
  })

  it('records the Org’s terms URL the buyer accepted on the Order, and shows the agreement above Stripe’s pay button', async () => {
    const org = await orgWithPaidTicketType()
    await setTermsUrl(org, terms)
    const buyer = await signedInPerson('Buyer')
    expect((await viewOf(buyer, org.code)).event.org.termsUrl).toBe(terms)

    const checkout = await buy(buyer, org, { acceptedTermsUrl: terms })

    expect(checkout.termsAgreement).toBe(
      'By paying you agree to the [terms](https://acme.example/terms).',
    )
    expect((await salesOf(org)).orders).toMatchObject([{ acceptedTermsUrl: terms }])
  })

  it('activates the mixed Order and sends the Buyer all three tickets with one invoice', async () => {
    const org = await orgWithPaidTicketType()
    const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }
    const checkout = await buy(buyer, org, { tickets: mixedTickets(org), needsInvoice: true })
    const invoiceId = org.payments.pay(org.accountId, checkout.checkoutId)
    expect(invoiceId).toBeTruthy()
    const delivery = checkoutCompleted(org.accountId, checkout.checkoutId, { invoiceId })
    await deliverStripeWebhook(delivery, org.mailer)
    await deliverStripeWebhook(delivery, org.mailer)

    const sales = await salesOf(org)
    expect(sales.orders).toMatchObject([{ status: 'completed' }])
    expect(sales.payments).toMatchObject([
      { status: 'succeeded', amountCents: 24200, providerInvoiceId: invoiceId },
    ])
    expect(sales.registrations).toMatchObject([
      { status: 'active' },
      { status: 'active' },
      { status: 'active' },
    ])
    const viewer = await call(event.getTickets, { code: org.code }, { context: buyer })
    expect(viewer.tickets).toMatchObject([
      { ticketType: 'General admission', own: true },
      { ticketType: 'VIP', own: false },
      { ticketType: 'VIP', own: false },
    ])
    expect(viewer.invoices).toHaveLength(1)
    const registrationId = viewer.invoices[0]?.registrationId
    if (!registrationId) throw new Error('No invoice')
    expect(await call(event.invoiceUrl, { registrationId }, { context: buyer })).toEqual({
      url: `https://invoice.stripe.test/i/${invoiceId}`,
    })
    const messages = sentTo(org.mailer, await emailOf(buyer))
    expect(messages).toHaveLength(1)
    expect(messages[0]?.inlineImages).toHaveLength(1)
    const { text, html } = messages[0] ?? {}
    expect(text?.match(/Acme\s+General admission\s+20 May\s+Wed · 09:00\s+Buyer/g)).toHaveLength(1)
    expect(text).toContain('2 VIP tickets')
    // Their looks' colours: aurora on the Buyer's ticket, gold in the list for VIP.
    expect(html?.match(/#3bcabb|#f1b638/g)).toEqual(['#3bcabb', '#f1b638'])
    expect(text).toContain(`/registrations/${registrationId}/invoice`)
  })

  it.each([
    ['without accepting them', null],
    ['having accepted terms the Org has since changed', 'https://acme.example/old-terms'],
  ])('refuses a buyer of an Org with terms %s with TERMS_NOT_ACCEPTED before Stripe is called', async (_, accepted) => {
    const org = await orgWithPaidTicketType()
    await setTermsUrl(org, terms)
    const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }

    await expect(
      register(buyer, org.code, org.paidTicketTypeId, { acceptedTermsUrl: accepted }),
    ).rejects.toMatchObject({
      code: 'TERMS_NOT_ACCEPTED',
      defined: true,
    })
    expect(org.payments.checkouts).toEqual([])
    expect(await salesOf(org)).toMatchObject({ orders: [], registeredCount: 0 })
  })

  it('registers on a free Ticket Type of an Org with terms without accepting them', async () => {
    const org = await orgWithPaidTicketType()
    await setTermsUrl(org, terms)
    const attendee = await signedInPerson('Attendee')

    await register(attendee, org.code, org.ticketTypeId)

    expect((await salesOf(org)).orders).toMatchObject([
      { status: 'completed', acceptedTermsUrl: null },
    ])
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

  /** Ada, who holds a free ticket, and `buyMore`, which orders `quantity` paid ones as a repeat. */
  async function holderBuyingMore(input: PublishedEventInput = {}) {
    const org = await orgWithPaidTicketType(input)
    const ada = { ...(await signedInPerson('Ada')), payments: org.payments }
    await register(ada, org.code, org.ticketTypeId)
    const buyMore = (forMe: boolean, quantity = 1) =>
      buy(ada, org, {
        tickets: [{ ticketTypeId: org.paidTicketTypeId, admits: wholeEvent, quantity }],
        repeat: true,
        forMe,
      })
    return { org, ada, buyMore }
  }

  it('sells more to a holder, who then holds both, with a payment of its own', async () => {
    const { org, ada, buyMore } = await holderBuyingMore()

    const checkout = await buyMore(true)
    const mailer = new InMemoryMailer()
    await deliverStripeWebhook(checkoutCompleted(org.accountId, checkout.checkoutId), mailer)

    const { tickets, payments } = await call(event.getTickets, { code: org.code }, { context: ada })
    expect(tickets).toMatchObject([
      { own: true, ticketType: 'General admission', orderNumber: 1 },
      { own: true, ticketType: 'VIP', orderNumber: 2 },
    ])
    expect(payments).toMatchObject([{ orderId: checkout.orderId }])
    expect((await salesOf(org)).orders.map(({ totalCents }) => totalCents).sort()).toEqual([
      0, 12100,
    ])
    expect(sentTo(mailer, await emailOf(ada))).toMatchObject([{ inlineImages: [{}] }])
  })

  it('confirms a paid repeat Order that has no ticket for its Buyer, with every PDF', async () => {
    const { org, ada, buyMore } = await holderBuyingMore()

    const { checkoutId } = await buyMore(false, 2)
    const mailer = new InMemoryMailer()
    const paid = checkoutCompleted(org.accountId, checkoutId, { invoiceId: 'in_1' })
    await deliverStripeWebhook(paid, mailer)

    const [confirmation, ...rest] = mailer.sent
    expect(rest).toEqual([])
    expect(confirmation?.to).toEqual([{ email: await emailOf(ada) }])
    expect(
      confirmation?.attachments?.filter(({ filename }) => filename.endsWith('.pdf')),
    ).toHaveLength(2)
    expect(confirmation?.text).toMatch(/registrations\/[^/]+\/invoice/)
  })

  it('refuses a holder another Order until their unfinished payment is over', async () => {
    const { org, ada, buyMore } = await holderBuyingMore()
    const { checkoutId } = await buyMore(true)
    const tickets = [{ ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 1 }]
    const free = () => placeOrder(ada, { code: org.code, tickets, repeat: true })

    await expect(free()).rejects.toMatchObject({ code: 'ALREADY_REGISTERED' })
    await expect(buyMore(true)).rejects.toMatchObject({ code: 'ALREADY_REGISTERED' })
    expect(org.payments.checkouts).toHaveLength(1)
    expect((await viewOf(ada, org.code)).viewer).toMatchObject({
      registered: true,
      canResumeCheckout: true,
    })

    await deliverStripeWebhook(checkoutExpired(org.accountId, checkoutId), new InMemoryMailer())
    await expect(free()).resolves.toEqual({ checkoutUrl: null })
  })

  it('refuses a first Order from a page opened before a paid one went through, charging nothing', async () => {
    const org = await orgWithPaidTicketType()
    const buyer = await signedInPerson('Buyer')
    const { checkoutId } = await buy(buyer, org)
    await deliverStripeWebhook(checkoutCompleted(org.accountId, checkoutId), new InMemoryMailer())

    await expect(buy(buyer, org)).rejects.toMatchObject({ code: 'ALREADY_REGISTERED' })

    expect(org.payments.checkouts).toHaveLength(1)
    expect((await salesOf(org)).orders).toHaveLength(1)
  })

  it.each([
    true,
    false,
  ])('starts a holder’s unpaid repeat Order again for the same people (Buyer attending: %s)', async (forMe) => {
    const { org, ada, buyMore } = await holderBuyingMore()
    await buyMore(forMe, 2)

    await call(event.startCheckoutAgain, { code: org.code }, { context: ada })

    expect(org.payments.checkouts).toMatchObject([{ status: 'expired' }, { status: 'open' }])
    const pending = (await salesOf(org)).registrations.filter((row) => row.status === 'pending')
    expect(pending).toHaveLength(2)
    expect(pending.filter((row) => row.personId)).toHaveLength(forMe ? 1 : 0)
  })

  it('lets someone buy while the ticket another Buyer named them on is unpaid', async () => {
    const org = await orgWithPaidTicketType({ namedTickets: true })
    const grace = await signedInPerson('Grace')
    const attendees = [{ name: 'Grace', email: await emailOf(grace) }]
    await buy(await signedInPerson('Buyer'), org, {
      tickets: [{ ticketTypeId: org.paidTicketTypeId, admits: wholeEvent, quantity: 1, attendees }],
    })
    // Opening the page claims the pending ticket.
    expect((await viewOf(grace, org.code)).viewer).toMatchObject({
      paymentPending: true,
      canResumeCheckout: false,
      buysAgain: false,
    })

    await orderNamedTickets({ ...org, owner: grace }, attendees)
    expect((await viewOf(grace, org.code)).viewer).toMatchObject({ registered: true })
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
    expect((await viewOf(buyer, org.code)).event.sales.state).toBe('on_sale')
    await call(
      event.update,
      {
        orgSlug: org.slug,
        code: org.code,
        version: org.current.version,
        event: { ...summit, endsAt: '2099-05-20T18:00' },
      },
      { context: org.owner },
    )
    expect(org.mailer.sent).toEqual([])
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
    expect((await viewOf(buyer, org.code)).event.sales.state).toBe('on_sale')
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
    await disconnectStripe(org)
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

  it('shows a pending Registration in the attendee list as pending, not cancelled, with its price', async () => {
    const org = await orgWithPaidTicketType()
    await buy(await signedInPerson('Buyer'), org)

    const { items } = await call(
      event.listRegistrations,
      { orgSlug: org.slug, code: org.code },
      { context: org.owner },
    )

    expect(items).toMatchObject([
      { name: 'Buyer', status: 'pending', priceCents: 12100, paymentUrl: null, payment: null },
    ])
  })
})

describe('a paid Registration', () => {
  it('is listed for the organizer with its price, and the attendee sees it but cannot cancel it themselves', async () => {
    const org = await orgWithPaidTicketType()
    const buyer = await signedInPerson('Buyer')
    const checkout = await buy(buyer, org)
    await deliverStripeWebhook(
      checkoutCompleted(org.accountId, checkout.checkoutId),
      new InMemoryMailer(),
    )

    expect((await viewOf(buyer, org.code)).viewer).toMatchObject({ registered: true, paid: true })
    await expect(cancelOwnTicket(buyer, org.code)).rejects.toMatchObject({
      code: 'REGISTRATION_PAID',
      defined: true,
    })
    expect(await salesOf(org)).toMatchObject({
      registrations: [{ status: 'active' }],
      registeredCount: 1,
    })
    const { items } = await call(
      event.listRegistrations,
      { orgSlug: org.slug, code: org.code },
      { context: org.owner },
    )
    expect(items).toMatchObject([{ name: 'Buyer', status: 'active', priceCents: 12100 }])
  })

  /** An Org's only paid place, bought and paid, with its Registration. */
  async function paidRegistration() {
    const org = await orgWithPaidTicketType({ capacity: 1 })
    const buyer = await signedInPerson('Buyer')
    const { checkoutId } = await buy(buyer, org)
    await deliverStripeWebhook(checkoutCompleted(org.accountId, checkoutId), new InMemoryMailer())
    const [registration] = (await salesOf(org)).registrations
    if (!registration) throw new Error('Not registered')
    return { org, buyer, checkoutId, registrationId: registration.id }
  }

  function cancelAttendee(
    context: ORPCContext,
    org: { slug: string; code: string },
    registrationId: string,
  ) {
    return call(
      event.cancelAttendeeRegistration,
      { orgSlug: org.slug, code: org.code, registrationId },
      { context },
    )
  }

  it.each(refusals('FORBIDDEN'))('cancelled by %s: refused with %s', async (caller, refusal) => {
    const { org, registrationId } = await paidRegistration()
    const context = await contextOf(caller, org)

    const cancelled = cancelAttendee(context, org, registrationId)

    if (refusal) await expect(cancelled).rejects.toMatchObject({ code: refusal })
    else await expect(cancelled).resolves.toBeUndefined()
    expect(await salesOf(org)).toMatchObject({
      registrations: [{ status: refusal ? 'active' : 'cancelled' }],
      orders: [{ status: 'completed' }],
      payments: [{ status: 'succeeded' }],
      registeredCount: refusal ? 1 : 0,
    })
  })

  it('cancelled by an organizer frees the seat for another buyer, and the email says the Org handles refunds', async () => {
    const { org, buyer, registrationId } = await paidRegistration()

    await cancelAttendee(org.owner, org, registrationId)

    const [sent, ...more] = sentTo(org.mailer, await emailOf(buyer))
    expect(more).toEqual([])
    expect(sent?.subject).toBe('Your ticket for Tech Summit was cancelled')
    for (const body of [sent?.text, sent?.html]) {
      expect(body).toContain('handles refunds')
      expect(body).toContain('help@acme.example')
    }
    await buy(await signedInPerson('Next buyer'), org)
    expect((await salesOf(org)).registeredCount).toBe(1)
  })

  it("can't be cancelled by another Org's owner", async () => {
    const { org, registrationId } = await paidRegistration()
    const other = await ownedOrg()

    await expect(
      cancelAttendee(other.owner, { slug: other.slug, code: org.code }, registrationId),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await salesOf(org)).toMatchObject({
      registrations: [{ status: 'active' }],
      registeredCount: 1,
    })
    expect(other.mailer.sent).toEqual([])
  })

  it.each([
    ['owner', true],
    ['admin', true],
    ['staff', false],
  ] as const)('lists its payment in Stripe to %s: %s', async (caller, shown) => {
    const { org, checkoutId } = await paidRegistration()

    const { items } = await call(
      event.listRegistrations,
      { orgSlug: org.slug, code: org.code },
      { context: await contextOf(caller, org) },
    )

    expect(items.map(({ paymentUrl, payment }) => ({ paymentUrl, payment }))).toEqual([
      {
        paymentUrl: shown
          ? `https://dashboard.stripe.test/${org.accountId}/payments/pi_${checkoutId}`
          : null,
        payment: { status: 'paid', refundedCents: 0 },
      },
    ])
  })
})

describe('a refund made in Stripe', () => {
  /** An Org's paid Registration for 121.00, its Stripe payment, and how to refund it there. */
  async function paid() {
    const org = await orgWithPaidTicketType()
    const buyer = await signedInPerson('Buyer')
    const { checkoutId } = await buy(buyer, org)
    await deliverStripeWebhook(checkoutCompleted(org.accountId, checkoutId), new InMemoryMailer())
    const paymentId = `pi_${checkoutId}`
    const deliver = (refundId: string, type?: 'created' | 'updated' | 'failed') =>
      deliverStripeWebhook(refundChanged(org.accountId, refundId, type), new InMemoryMailer(), {
        payments: org.payments,
      })
    return { org, buyer, paymentId, deliver }
  }

  async function attendeesOf(org: PaidOrg, context: ORPCContext = org.owner) {
    const { items } = await call(
      event.listRegistrations,
      { orgSlug: org.slug, code: org.code },
      { context },
    )
    return items.map(({ status, payment }) => ({ status, payment }))
  }

  async function refundsOf(org: PaidOrg) {
    return org.owner
      .getDb()
      .select()
      .from(schema.refund)
      .where(eq(schema.refund.organizationId, org.orgId))
  }

  it.each([
    ['no refund', 'paid', 'paid', 0, []],
    ['a pending refund', 'paid', 'paid', 0, [[12100, 'pending']]],
    [
      'a succeeded partial refund',
      'partly_refunded',
      'partly_refunded',
      5000,
      [[5000, 'succeeded']],
    ],
    [
      'succeeded refunds that cover the payment',
      'refunded',
      'refunded',
      12100,
      [
        [5000, 'succeeded'],
        [7100, 'succeeded'],
      ],
    ],
    [
      'a succeeded and a pending refund',
      'partly_refunded',
      'partly_refunded',
      5000,
      [
        [5000, 'succeeded'],
        [7100, 'pending'],
      ],
    ],
    ['a failed refund', 'refund_failed', 'paid', 0, [[12100, 'failed']]],
    [
      'a failed refund, then one that succeeded',
      'refunded',
      'refunded',
      12100,
      [
        [12100, 'failed'],
        [12100, 'succeeded'],
      ],
    ],
  ] as const)('with %s shows the paid Order as %s, to its Buyer as %s, refunded %i, and keeps the Registration active', async (_, status, toBuyer, refundedCents, made) => {
    const { org, buyer, paymentId, deliver } = await paid()

    for (const [amountCents, refundStatus] of made) {
      const refundId = org.payments.refund(org.accountId, paymentId, amountCents)
      org.payments.updateRefund(refundId, { status: refundStatus })
      const response = await deliver(refundId)
      expect(response.status).toBe(200)
    }

    expect(await attendeesOf(org)).toEqual([
      { status: 'active', payment: { status, refundedCents } },
    ])
    expect(await paymentsSeenBy(buyer, org)).toMatchObject([{ status: toBuyer, refundedCents }])
    expect(await refundsOf(org)).toHaveLength(made.length)
    expect(await salesOf(org)).toMatchObject({
      orders: [{ status: 'completed' }],
      registrations: [{ status: 'active' }],
      payments: [{ status: 'succeeded' }],
      registeredCount: 1,
    })
  })

  it('stores what Stripe returns now, whatever the delivery or its order', async () => {
    const { org, paymentId, deliver } = await paid()
    const refundId = org.payments.refund(org.accountId, paymentId, 5000)
    await deliver(refundId, 'created')
    expect(await refundsOf(org)).toMatchObject([{ status: 'pending' }])
    org.payments.updateRefund(refundId, { status: 'succeeded' })

    await deliver(refundId, 'updated')
    await deliver(refundId, 'updated')
    // A late `refund.created`, sent when the refund was pending.
    await deliver(refundId, 'created')

    const [payment] = (await salesOf(org)).payments
    expect(await refundsOf(org)).toEqual([
      {
        id: expect.any(String),
        organizationId: org.orgId,
        paymentId: payment?.id,
        providerRefundId: refundId,
        amountCents: 5000,
        status: 'succeeded',
        createdAt: expect.any(Date),
      },
    ])

    org.payments.updateRefund(refundId, { status: 'failed' })
    await deliver(refundId, 'failed')

    expect(await refundsOf(org)).toMatchObject([{ status: 'failed', amountCents: 5000 }])
    expect(await attendeesOf(org)).toEqual([
      { status: 'active', payment: { status: 'refund_failed', refundedCents: 0 } },
    ])
  })

  it.each([
    ['a payment Venuta doesn’t have', 'pi_someone_else', undefined],
    ['a refund Stripe doesn’t show on the account', undefined, 'acct_someone_else'],
  ])('changes nothing for %s', async (_, otherPayment, otherAccount) => {
    const { org, paymentId } = await paid()
    const refundId = org.payments.refund(org.accountId, otherPayment ?? paymentId, 5000)
    org.payments.updateRefund(refundId, { status: 'succeeded' })

    const response = await deliverStripeWebhook(
      refundChanged(otherAccount ?? org.accountId, refundId),
      new InMemoryMailer(),
      { payments: org.payments },
    )

    expect(response.status).toBe(200)
    expect(await refundsOf(org)).toEqual([])
    expect(await attendeesOf(org)).toEqual([
      { status: 'active', payment: { status: 'paid', refundedCents: 0 } },
    ])
  })

  it('refuses a refund delivery signed with another secret', async () => {
    const { org, paymentId } = await paid()
    const refundId = org.payments.refund(org.accountId, paymentId, 5000)

    const response = await deliverStripeWebhook(
      refundChanged(org.accountId, refundId),
      new InMemoryMailer(),
      { secret: 'whsec_someone_else', payments: org.payments },
    )

    expect(response.status).toBe(400)
    expect(await refundsOf(org)).toEqual([])
  })

  it('records nothing on another Org that names the first Org’s payment from its own account', async () => {
    const first = await paid()
    const second = await paid()
    const refundId = second.org.payments.refund(second.org.accountId, first.paymentId, 5000)
    second.org.payments.updateRefund(refundId, { status: 'succeeded' })

    await second.deliver(refundId)

    expect(await refundsOf(first.org)).toEqual([])
    expect(await refundsOf(second.org)).toEqual([])
  })

  it.each(refusals(null))('listed to %s: refused with %s', async (caller, refusal) => {
    const { org, paymentId, deliver } = await paid()
    const refundId = org.payments.refund(org.accountId, paymentId, 5000)
    org.payments.updateRefund(refundId, { status: 'succeeded' })
    await deliver(refundId)

    const listed = attendeesOf(org, await contextOf(caller, org))

    if (refusal) await expect(listed).rejects.toMatchObject({ code: refusal })
    else
      expect(await listed).toEqual([
        { status: 'active', payment: { status: 'partly_refunded', refundedCents: 5000 } },
      ])
  })
})

describe('the payments on My tickets', () => {
  it('are of each paid Order the Person placed, never of the Order that gave them a ticket', async () => {
    const org = await orgWithPaidTicketType({ namedTickets: true })
    const [buyer, guest] = [await signedInPerson('Buyer'), await signedInPerson('Guest')]
    const orderFor = async (ticketTypeId: string, email: string, repeat = false) => {
      const attendees = [{ name: 'Guest', email }]
      const tickets = [{ ticketTypeId, admits: wholeEvent, quantity: 1, attendees }]
      const bought = await buy(buyer, org, { tickets, repeat })
      await deliverStripeWebhook(checkoutCompleted(org.accountId, bought.checkoutId), org.mailer)
      return bought
    }
    const refunded = await orderFor(org.paidTicketTypeId, await emailOf(guest))
    const refundId = org.payments.refund(org.accountId, `pi_${refunded.checkoutId}`, 12100)
    org.payments.updateRefund(refundId, { status: 'succeeded' })
    await deliverStripeWebhook(refundChanged(org.accountId, refundId), org.mailer, {
      payments: org.payments,
    })
    const paid = await orderFor(org.paidTicketTypeId, newSignUp('Lin').email, true)
    const free = {
      ticketTypeId: org.ticketTypeId,
      admits: wholeEvent,
      quantity: 1,
      attendees: [newSignUp('Free')],
    }
    await placeOrder(buyer, { code: org.code, tickets: [free], repeat: true })

    expect(await paymentsSeenBy(buyer, org)).toEqual([
      { orderId: refunded.orderId, status: 'refunded', refundedCents: 12100 },
      { orderId: paid.orderId, status: 'paid', refundedCents: 0 },
    ])
    expect(await call(event.getTickets, { code: org.code }, { context: guest })).toMatchObject({
      tickets: [{ own: true, orderId: null }],
      payments: [],
    })
  })
})

describe('a paid Order after a cancel', () => {
  function listed(org: { slug: string; code: string }, context: ORPCContext) {
    return call(event.listRegistrations, { orgSlug: org.slug, code: org.code }, { context })
  }

  it.each([
    ['no refund', 'needs_refund', 'paid', 0, 1, []],
    ['a pending refund', 'needs_refund', 'paid', 0, 1, [[12100, 'pending']]],
    [
      'a succeeded partial refund',
      'needs_refund',
      'partly_refunded',
      5000,
      1,
      [[5000, 'succeeded']],
    ],
    ['a failed refund', 'needs_refund', 'paid', 0, 1, [[12100, 'failed']]],
    [
      'succeeded refunds that cover the payment',
      'refunded',
      'refunded',
      12100,
      0,
      [
        [5000, 'succeeded'],
        [7100, 'succeeded'],
      ],
    ],
  ] as const)('with %s, once the Event is cancelled, shows as %s, to its Buyer as %s, refunded %i, counting %i as needing a refund', async (_, status, toBuyer, refundedCents, needsRefundCount, made) => {
    const org = await orgWithPaidTicketType()
    const buyer = await signedInPerson('Buyer')
    const { refund } = await buyAndPay(buyer, org)
    for (const [amountCents, refundStatus] of made) await refund(amountCents, refundStatus)

    await cancelEvent(org.owner, org, org.current.version)

    expect(await listed(org, org.owner)).toMatchObject({
      items: [{ status: 'cancelled', payment: { status, refundedCents } }],
      needsRefundCount,
    })
    expect(await paymentsSeenBy(buyer, org)).toMatchObject([{ status: toBuyer, refundedCents }])
  })

  it('counts only a cancelled paid Registration, not an active paid one nor a cancelled free one', async () => {
    const org = await orgWithPaidTicketType()
    const free = await signedInPerson('Free')
    await register(free, org.code)
    await cancelOwnTicket(free, org.code)
    await buyAndPay(await signedInPerson('Active'), org)
    const { registrationId } = await buyAndPay(await signedInPerson('Cancelled'), org)
    await call(
      event.cancelAttendeeRegistration,
      { orgSlug: org.slug, code: org.code, registrationId },
      { context: org.owner },
    )

    const { items, needsRefundCount } = await listed(org, org.owner)

    expect(items.map(({ name, status, payment }) => ({ name, status, payment }))).toEqual([
      {
        name: 'Cancelled',
        status: 'cancelled',
        payment: { status: 'needs_refund', refundedCents: 0 },
      },
      { name: 'Active', status: 'active', payment: { status: 'paid', refundedCents: 0 } },
      { name: 'Free', status: 'cancelled', payment: null },
    ])
    expect(needsRefundCount).toBe(1)
  })

  it('counts a mixed Order only once for cancelled paid tickets and never for its free ticket', async () => {
    const org = await orgWithPaidTicketType()
    const buyer = await signedInPerson('Buyer')
    const checkout = await buy(buyer, org, { tickets: mixedTickets(org) })
    await deliverStripeWebhook(checkoutCompleted(org.accountId, checkout.checkoutId), org.mailer)

    await cancelOwnTicket(buyer, org.code)
    const afterFree = await listed(org, org.owner)
    expect(afterFree.needsRefundCount).toBe(0)
    expect(afterFree.items.find((row) => row.priceCents === 0)?.payment).toBeNull()

    await cancelEvent(org.owner, org, org.current.version)
    expect((await listed(org, org.owner)).needsRefundCount).toBe(1)
  })

  it.each([
    ['no refund', 'needs_refund', 1, []],
    ['a succeeded refund smaller than its price', 'needs_refund', 1, [[12099, 'succeeded']]],
    ['a pending refund of its price', 'needs_refund', 1, [[12100, 'pending']]],
    ['a succeeded refund of its price', 'partly_refunded', 0, [[12100, 'succeeded']]],
  ] as const)('with 1 of 3 tickets cancelled and %s, shows only that ticket as %s, counting the Order %i times', async (_, cancelledStatus, needsRefundCount, made) => {
    const org = await orgWithPaidTicketType()
    const { registrationIds, refund } = await buyAndPay(await signedInPerson('Buyer'), org, 3)
    const [cancelled] = registrationIds
    await call(
      event.cancelAttendeeRegistration,
      { orgSlug: org.slug, code: org.code, registrationId: cancelled ?? '' },
      { context: org.owner },
    )
    for (const [amountCents, refundStatus] of made) await refund(amountCents, refundStatus)

    const { items, needsRefundCount: counted } = await listed(org, org.owner)

    const statusOf = (id: string | undefined) =>
      items.find((item) => item.id === id)?.payment?.status
    const active = registrationIds.slice(1).map(statusOf)
    expect({ cancelled: statusOf(cancelled), active, counted }).toEqual({
      cancelled: cancelledStatus,
      active: made.some(([, status]) => status === 'succeeded')
        ? ['partly_refunded', 'partly_refunded']
        : ['paid', 'paid'],
      counted: needsRefundCount,
    })
  })

  it('counts every paid Order needing a refund, not only the ones on the first page', async () => {
    const org = await orgWithPaidTicketType()
    await buyAndPay(await signedInPerson('First'), org)
    await buyAndPay(await signedInPerson('Second'), org)
    await cancelEvent(org.owner, org, org.current.version)

    const first = await call(
      event.listRegistrations,
      { orgSlug: org.slug, code: org.code, limit: 1 },
      { context: org.owner },
    )

    expect(first).toMatchObject({ items: [{ name: 'Second' }], needsRefundCount: 2 })
  })

  it.each([
    ['owner', true],
    ['admin', true],
    ['staff', false],
  ] as const)('links %s to its payment in Stripe: %s', async (caller, linked) => {
    const org = await orgWithPaidTicketType()
    const { paymentId } = await buyAndPay(await signedInPerson('Buyer'), org)
    await cancelEvent(org.owner, org, org.current.version)

    const { items, needsRefundCount } = await listed(org, await contextOf(caller, org))

    expect(items.map(({ paymentUrl, payment }) => ({ paymentUrl, payment }))).toEqual([
      {
        paymentUrl: linked
          ? `https://dashboard.stripe.test/${org.accountId}/payments/${paymentId}`
          : null,
        payment: { status: 'needs_refund', refundedCents: 0 },
      },
    ])
    expect(needsRefundCount).toBe(1)
  })

  it('shows another Org neither the rows nor the count', async () => {
    const org = await orgWithPaidTicketType()
    await buyAndPay(await signedInPerson('Buyer'), org)
    await cancelEvent(org.owner, org, org.current.version)
    const other = await ownedOrg()

    await expect(listed({ slug: other.slug, code: org.code }, other.owner)).resolves.toEqual({
      items: [],
      nextCursor: null,
      needsRefundCount: 0,
    })
  })

  it('tells each paid attendee in the Event cancel email that the Org handles refunds, and a free one nothing about refunds', async () => {
    const org = await orgWithPaidTicketType()
    const free = await signedInPerson('Free')
    await register(free, org.code)
    const paidBuyer = await signedInPerson('Paid')
    await buyAndPay(paidBuyer, org)
    const mixedBuyer = await signedInPerson('Mixed')
    const mixedAddress = await emailOf(mixedBuyer)
    const { checkoutId } = await buy(mixedBuyer, org, { tickets: mixedTickets(org) })
    await deliverStripeWebhook(checkoutCompleted(org.accountId, checkoutId), new InMemoryMailer())
    await mixedBuyer
      .getDb()
      .update(schema.person)
      .set({ email: mixedAddress.toUpperCase() })
      .where(eq(schema.person.email, mixedAddress))

    await cancelEvent(org.owner, org, org.current.version)

    const [paidEmail] = sentTo(org.mailer, await emailOf(paidBuyer))
    const [freeEmail] = sentTo(org.mailer, await emailOf(free))
    const [mixedEmail] = sentTo(org.mailer, mixedAddress)
    expect(org.mailer.sent).toHaveLength(3)
    for (const [sent, mentionsRefunds] of [
      [paidEmail, true],
      [mixedEmail, true],
      [freeEmail, false],
    ] as const) {
      expect(sent?.subject).toBe('Tech Summit is cancelled')
      for (const body of [sent?.text, sent?.html]) {
        expect(/refund|paid/i.test(body ?? '')).toBe(mentionsRefunds)
      }
    }
  })

  it.each([
    ['only free Registrations', false, 'free'],
    ['a pending paid Order', false, 'pending'],
    ['a paid Order', true, 'paid'],
  ] as const)('says whether an Event with %s has paid Orders: %s', async (_, paying, buying) => {
    const org = await orgWithPaidTicketType()
    await register(await signedInPerson('Free'), org.code)
    if (buying === 'paid') await buyAndPay(await signedInPerson('Buyer'), org)
    if (buying === 'pending') await buy(await signedInPerson('Buyer'), org)

    const got = await call(event.get, { orgSlug: org.slug, code: org.code }, { context: org.owner })

    expect(got.hasPaidOrders).toBe(paying)
  })
})

describe('the invoice of a paid Registration', () => {
  it('is linked on the tickets page and in the confirmation email, and only its attendee can open it', async () => {
    const org = await orgWithPaidTicketType()
    const mailer = new InMemoryMailer()
    const buyer = await signedInPerson('Buyer')
    const { invoiceId, registrationId } = await buyInvoiced(buyer, org, mailer)

    expect((await salesOf(org)).payments).toMatchObject([{ providerInvoiceId: invoiceId }])
    expect(
      (await call(event.getTickets, { code: org.code }, { context: buyer })).invoices[0]
        ?.registrationId,
    ).toBe(registrationId)
    const [sent] = sentTo(mailer, await emailOf(buyer))
    expect(sent?.text).toContain(`http://localhost:3000/registrations/${registrationId}/invoice`)

    const open = (context: ORPCContext) =>
      call(
        event.invoiceUrl,
        { registrationId },
        { context: { ...context, payments: org.payments } },
      )
    expect(await open(buyer)).toEqual({ url: `https://invoice.stripe.test/i/${invoiceId}` })
    // The Org's owner reads it in Stripe, not here.
    for (const other of [org.owner, await signedInPerson('Other')]) {
      await expect(open(other)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    }
  })

  it('shows invoices per Order and support to a Buyer who holds no ticket', async () => {
    const org = await orgWithPaidTicketType({
      namedTickets: true,
      location: { kind: 'online', url: 'https://meet.example.com/live' },
    })
    const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }
    const services = createTestAuth()
    const input = newSignUp('Grace')
    const attendees = [{ name: 'Grace', email: input.email }]
    const checkout = await buy(buyer, org, {
      needsInvoice: true,
      tickets: [{ ticketTypeId: org.paidTicketTypeId, admits: wholeEvent, quantity: 1, attendees }],
    })
    const headers = await signUpVerifiedAndSignIn(services.auth, services.mailer, input)
    const guest = testContext(services, headers)
    expect((await viewOf(guest, org.code)).viewer).toMatchObject({
      paymentPending: true,
      canResumeCheckout: false,
    })
    expect((await viewOf(buyer, org.code)).viewer).toMatchObject({ canResumeCheckout: true })
    expect(await call(event.getTickets, { code: org.code }, { context: buyer })).toMatchObject({
      checkout: { id: checkout.orderId, status: 'pending' },
      tickets: [],
      supportEmail: 'help@acme.example',
    })
    expect(await call(event.getTickets, { code: org.code }, { context: guest })).toMatchObject({
      checkout: null,
      tickets: [],
      supportEmail: null,
    })
    const invoiceId = org.payments.pay(org.accountId, checkout.checkoutId)
    const mailer = new InMemoryMailer()
    await deliverStripeWebhook(
      checkoutCompleted(org.accountId, checkout.checkoutId, { invoiceId }),
      mailer,
    )
    const [ticket] = (await salesOf(org)).registrations
    if (!ticket) throw new Error('No ticket')
    expect(sentTo(mailer, await emailOf(buyer))[0]?.text).toContain(
      `/registrations/${ticket.id}/invoice`,
    )
    expect((await viewOf(guest, org.code)).viewer).toMatchObject({
      paid: true,
      registered: true,
      hasTickets: true,
    })
    expect(await call(event.getTickets, { code: org.code }, { context: guest })).toMatchObject({
      joinLink: 'https://meet.example.com/live',
      invoices: [],
      tickets: [{ id: ticket.id, own: true }],
    })
    expect((await viewOf(buyer, org.code)).viewer).toMatchObject({
      registered: false,
      hasTickets: true,
    })
    const second = await buy(buyer, org, {
      repeat: true,
      needsInvoice: true,
      tickets: [
        {
          ticketTypeId: org.paidTicketTypeId,
          admits: wholeEvent,
          quantity: 1,
          attendees: [newSignUp('Lin')],
        },
      ],
    })
    const returning = () =>
      call(event.getTickets, { code: org.code, orderId: second.orderId }, { context: buyer })
    expect(await returning()).toMatchObject({ checkout: { id: second.orderId, status: 'pending' } })
    expect(
      (await call(event.listPersonal, { section: 'upcoming' }, { context: buyer })).items,
    ).toMatchObject([{ shortCode: org.code, status: 'others' }])
    const secondInvoice = org.payments.pay(org.accountId, second.checkoutId)
    await deliverStripeWebhook(
      checkoutCompleted(org.accountId, second.checkoutId, { invoiceId: secondInvoice }),
      mailer,
    )
    const page = await returning()
    expect(page).toMatchObject({
      checkout: { id: second.orderId, status: 'completed' },
      supportEmail: 'help@acme.example',
      joinLink: null,
      tickets: [{ attendeeName: 'Grace' }, { attendeeName: 'Lin' }],
      invoices: [
        { orderId: checkout.orderId, registrationId: ticket.id },
        { orderId: second.orderId },
      ],
    })
    expect(
      await call(
        event.getTickets,
        { code: org.code, orderId: second.orderId },
        { context: org.owner },
      ),
    ).toMatchObject({
      checkout: null,
      tickets: [],
      invoices: [],
      supportEmail: null,
      joinLink: null,
    })
    const invoice = { registrationId: ticket.id }
    await expect(call(event.invoiceUrl, invoice, { context: buyer })).resolves.toEqual({
      url: `https://invoice.stripe.test/i/${invoiceId}`,
    })
    await expect(call(event.invoiceUrl, invoice, { context: guest })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
  })

  it('is still linked and opens once an organizer cancelled the Registration', async () => {
    const org = await orgWithPaidTicketType()
    const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }
    const { invoiceId, registrationId } = await buyInvoiced(buyer, org)
    await call(
      event.cancelAttendeeRegistration,
      { orgSlug: org.slug, code: org.code, registrationId },
      { context: org.owner },
    )

    expect(await call(event.getTickets, { code: org.code }, { context: buyer })).toMatchObject({
      invoices: [{ registrationId }],
      tickets: [{ id: registrationId, cancelled: true }],
    })
    expect(
      (await call(event.listPersonal, { section: 'upcoming' }, { context: buyer })).items,
    ).toMatchObject([{ status: 'ticket_cancelled' }])
    expect(await call(event.invoiceUrl, { registrationId }, { context: buyer })).toEqual({
      url: `https://invoice.stripe.test/i/${invoiceId}`,
    })
  })

  it('is neither linked nor found when the buyer asked for none', async () => {
    const org = await orgWithPaidTicketType()
    const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }
    const mailer = new InMemoryMailer()
    const { checkoutId } = await buy(buyer, org)
    await deliverStripeWebhook(checkoutCompleted(org.accountId, checkoutId), mailer)

    expect((await viewOf(buyer, org.code)).viewer).toMatchObject({
      paid: true,
    })
    expect((await call(event.getTickets, { code: org.code }, { context: buyer })).invoices).toEqual(
      [],
    )
    expect(sentTo(mailer, await emailOf(buyer))[0]?.text).not.toContain('/invoice')
    const registrationId = (await salesOf(org)).registrations[0]?.id ?? ''
    await expect(
      call(event.invoiceUrl, { registrationId }, { context: buyer }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('answers PAYMENT_ACCOUNT_UNREACHABLE when Stripe no longer has the Org’s account', async () => {
    const org = await orgWithPaidTicketType()
    const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }
    const { registrationId } = await buyInvoiced(buyer, org)
    org.payments.accounts.delete(org.accountId)

    await expect(
      call(event.invoiceUrl, { registrationId }, { context: buyer }),
    ).rejects.toMatchObject({ code: 'PAYMENT_ACCOUNT_UNREACHABLE', defined: true })
  })
})

describe('a refund of an invoiced Order', () => {
  function listed(org: { slug: string; code: string }, context: ORPCContext) {
    return call(event.listRegistrations, { orgSlug: org.slug, code: org.code }, { context })
  }

  it.each([
    ['a succeeded partial refund', true, false, [[5000, 'succeeded']], true],
    [
      'a succeeded refund after its Registration was cancelled',
      true,
      true,
      [[12100, 'succeeded']],
      true,
    ],
    ['no refund', true, false, [], false],
    ['only a pending refund', true, false, [[5000, 'pending']], false],
    ['only a failed refund', true, false, [[5000, 'failed']], false],
    ['a succeeded refund but no invoice', false, false, [[5000, 'succeeded']], false],
  ] as const)('with %s reminds the organizer to check for a credit note: %s', async (_, invoiced, cancelled, made, checkCreditNote) => {
    const org = await orgWithPaidTicketType()
    const buyer = await signedInPerson('Buyer')
    const { refund, registrationId } = invoiced
      ? await buyInvoiced(buyer, org)
      : await buyAndPay(buyer, org)
    if (cancelled) {
      await call(
        event.cancelAttendeeRegistration,
        { orgSlug: org.slug, code: org.code, registrationId },
        { context: org.owner },
      )
    }
    for (const [amountCents, status] of made) await refund(amountCents, status)

    const { items } = await listed(org, org.owner)

    expect(items).toMatchObject([{ checkCreditNote }])
  })

  it.each([
    ['owner', true],
    ['admin', true],
    ['staff', false],
  ] as const)('links %s to the invoice in Stripe: %s', async (caller, linked) => {
    const org = await orgWithPaidTicketType()
    const { invoiceId, refund } = await buyInvoiced(await signedInPerson('Buyer'), org)
    await refund(5000, 'succeeded')

    const { items } = await listed(org, await contextOf(caller, org))

    expect(
      items.map(({ invoiceUrl, checkCreditNote }) => ({ invoiceUrl, checkCreditNote })),
    ).toEqual([
      {
        invoiceUrl: linked
          ? `https://dashboard.stripe.test/${org.accountId}/invoices/${invoiceId}`
          : null,
        checkCreditNote: true,
      },
    ])
  })

  it('shows another Org neither the invoice nor its link', async () => {
    const org = await orgWithPaidTicketType()
    const { invoiceId, refund } = await buyInvoiced(await signedInPerson('Buyer'), org)
    await refund(5000, 'succeeded')
    const other = await orgWithPaidTicketType()
    await buyAndPay(await signedInPerson('Other buyer'), other)

    const own = await listed(other, other.owner)
    const theirs = await listed({ slug: other.slug, code: org.code }, other.owner)

    expect(own.items).toMatchObject([{ name: 'Other buyer', invoiceUrl: null }])
    expect(theirs.items).toEqual([])
    expect(JSON.stringify([own, theirs])).not.toContain(invoiceId)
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
    expect(sent?.subject).toBe("You're going to Tech Summit")
    expect(sent?.text).toContain('help@acme.example')
    expect(sent?.text).toContain('To cancel a paid ticket, write to Acme.')
    expect(sent?.text).not.toContain('Cancel on your tickets page')
    expect((await viewOf(buyer, org.code)).viewer).toMatchObject({
      registered: true,
      paymentPending: false,
      canResumeCheckout: false,
    })
  })

  it.each([
    true,
    false,
  ])('emails named Attendees once on payment (Buyer attending: %s)', async (attending) => {
    const org = await orgWithPaidTicketType({
      namedTickets: true,
      location: { kind: 'online', url: 'https://meet.example.com/private' },
    })
    const mailer = new InMemoryMailer()
    const buyer = { ...(await signedInPerson('Ada King')), mailer }
    const email = await emailOf(buyer)
    const attendees = [{ name: 'Grace', email: guestEmail('grace') }]
    if (attending) attendees.push({ name: 'Ada', email })
    const checkout = await buy(buyer, org, {
      tickets: [
        {
          ticketTypeId: org.paidTicketTypeId,
          admits: wholeEvent,
          quantity: attendees.length,
          attendees,
        },
      ],
    })
    expect(mailer.sent).toEqual([])
    const delivery = checkoutCompleted(org.accountId, checkout.checkoutId)
    await deliverStripeWebhook(delivery, mailer)
    await deliverStripeWebhook(delivery, mailer)
    expect(mailer.sent).toHaveLength(2)
    expect(mailer.sent.flatMap((message) => message.inlineImages ?? [])).toEqual([])
    const [message] = sentTo(mailer, guestEmail('grace'))
    expect(message?.text).toContain('Ada King')
    expect(message?.text).toContain('Tech Summit')
    const [confirmation] = sentTo(mailer, email)
    expect(confirmation?.text).toContain('Grace')
    if (!attending) {
      expect(confirmation?.text).not.toContain('https://meet.example.com/private')
      expect(confirmation?.attachments).toBeUndefined()
    }
  })

  it('releases every seat across Ticket Types exactly once when a mixed Checkout expires', async () => {
    const org = await orgWithPaidTicketType({ capacity: 2 })
    const buyer = await signedInPerson('Buyer')
    const checkout = await buy(buyer, org, { tickets: mixedTickets(org) })
    const mailer = new InMemoryMailer()
    const delivery = checkoutExpired(org.accountId, checkout.checkoutId)

    const upcoming = () => call(event.listPersonal, { section: 'upcoming' }, { context: buyer })
    expect((await upcoming()).items).toMatchObject([{ shortCode: org.code, status: 'pending' }])
    const first = await deliverStripeWebhook(delivery, mailer)
    const repeat = await deliverStripeWebhook(delivery, mailer)

    expect((await upcoming()).items).toEqual([])
    expect([first.status, repeat.status]).toEqual([200, 200])
    expect(await salesOf(org)).toMatchObject({
      orders: [{ status: 'cancelled' }],
      registrations: [{ status: 'cancelled' }, { status: 'cancelled' }, { status: 'cancelled' }],
      payments: [{ status: 'expired', providerPaymentId: null }],
      registeredCount: 0,
    })
    expect(
      await call(
        event.getTickets,
        { code: org.code, orderId: checkout.orderId },
        { context: buyer },
      ),
    ).toMatchObject({ checkout: { id: checkout.orderId, status: 'cancelled' }, tickets: [] })
    expect(mailer.sent).toEqual([])
    expect((await viewOf(buyer, org.code)).viewer).toMatchObject({
      hasTickets: false,
      cancelled: false,
    })
    expect((await viewOf(buyer, org.code)).event.sales.state).toBe('on_sale')
    expect(await ticketTypesOf(buyer, org.id)).toMatchObject([
      { registeredCount: 0 },
      { registeredCount: 0 },
    ])
    await buy(await signedInPerson('Next'), org, { tickets: mixedTickets(org) })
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
    expect(mailer.sent.flatMap((message) => message.inlineImages ?? [])).toHaveLength(
      first === 'completed' ? 1 : 0,
    )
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
      const response = await deliverStripeWebhook(delivery, mailer, { secret })
      expect(response.status).toBe(secret ? 400 : 200)
    }

    expect(await salesOf(org)).toMatchObject({
      orders: [{ status: 'pending' }],
      registrations: [{ status: 'pending' }],
      payments: [{ status: 'pending', providerPaymentId: null }],
    })
    expect(mailer.sent).toEqual([])
  })

  it.each([
    ['', () => {}],
    [
      ' and its Stripe account was out of reach',
      (org: PaidOrg) => org.payments.accounts.delete(org.accountId),
    ],
  ])('records the payment but leaves the Registration cancelled, sending nothing, when the buyer paid just before the Event was cancelled%s', async (_, breakStripe) => {
    const { org, checkout, mailer } = await bought()
    org.payments.pay(org.accountId, checkout.checkoutId)
    breakStripe(org)
    await cancelEvent(org.owner, org, org.current.version)
    expect(await salesOf(org)).toMatchObject({
      orders: [{ status: 'cancelled' }],
      registrations: [{ status: 'cancelled' }],
      registeredCount: 0,
    })

    await deliverStripeWebhook(checkoutCompleted(org.accountId, checkout.checkoutId), mailer)

    expect(await salesOf(org)).toMatchObject({
      orders: [{ status: 'completed' }],
      registrations: [{ status: 'cancelled' }],
      payments: [{ status: 'succeeded' }],
      registeredCount: 0,
    })
    expect(mailer.sent).toEqual([])
    await expect(
      call(event.listRegistrations, { orgSlug: org.slug, code: org.code }, { context: org.owner }),
    ).resolves.toMatchObject({
      items: [{ status: 'cancelled', payment: { status: 'needs_refund', refundedCents: 0 } }],
      needsRefundCount: 1,
    })
  })
})

describe('starting a paid Checkout again', () => {
  /** A buyer who left their Checkout unpaid and comes back to the Event to start again. */
  async function leftUnpaid(input: PublishedEventInput = {}, termsUrl: string | null = null) {
    const org = await orgWithPaidTicketType(input)
    if (termsUrl) await setTermsUrl(org, termsUrl)
    const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }
    const checkout = await buy(buyer, org, { acceptedTermsUrl: termsUrl })
    const startAgain = () => call(event.startCheckoutAgain, { code: org.code }, { context: buyer })
    return { org, buyer, checkout, startAgain }
  }

  it.each([
    true,
    false,
  ])('restarts a named Checkout with the original Attendees after turning off the switch (Buyer attending: %s)', async (attending) => {
    const org = await orgWithPaidTicketType({ namedTickets: true })
    const buyer = { ...(await signedInPerson('Ada')), payments: org.payments }
    const email = await emailOf(buyer)
    const attendees = [{ name: 'Grace', email: guestEmail('grace') }]
    if (attending) attendees.push({ name: 'Ada', email })
    const tickets = [
      {
        ticketTypeId: org.paidTicketTypeId,
        admits: wholeEvent,
        quantity: attendees.length,
        attendees,
      },
    ]
    await buy(buyer, org, { tickets })
    expect((await viewOf(buyer, org.code)).viewer?.paymentPending).toBe(true)
    await call(
      event.update,
      {
        orgSlug: org.slug,
        code: org.code,
        version: org.current.version,
        event: { ...summit, namedTickets: false },
      },
      { context: org.owner },
    )
    await call(event.startCheckoutAgain, { code: org.code }, { context: buyer })
    const pending = (await salesOf(org)).registrations.filter((row) => row.status === 'pending')
    expect(pending.map((row) => row.attendeeEmail).sort()).toEqual(
      attendees.map((a) => a.email).sort(),
    )
    expect(pending.find((row) => row.attendeeName === 'Grace')?.personId).toBeNull()
  })

  it('starts again when the Buyer has since claimed a ticket', async () => {
    const org = await orgWithPaidTicketType({ namedTickets: true })
    const buyer = { ...(await signedInPerson('Ada')), payments: org.payments }
    const attendees = [{ name: 'Grace', email: guestEmail('grace') }]
    await buy(buyer, org, {
      tickets: [{ ticketTypeId: org.paidTicketTypeId, admits: wholeEvent, quantity: 1, attendees }],
    })
    await orderNamedTickets(org, [{ name: 'Ada', email: await emailOf(buyer) }])
    await call(event.getTickets, { code: org.code }, { context: buyer })
    expect((await viewOf(buyer, org.code)).viewer).toMatchObject({
      registered: true,
      paymentPending: true,
      canResumeCheckout: true,
    })
    expect(
      (await call(event.listPersonal, { section: 'upcoming' }, { context: buyer })).items,
    ).toMatchObject([{ status: 'attending' }])

    await call(event.startCheckoutAgain, { code: org.code }, { context: buyer })

    expect(org.payments.checkouts).toMatchObject([{ status: 'expired' }, { status: 'open' }])
  })

  it('restarts the whole mixed Order with the same ticket for the Buyer after a move', async () => {
    const org = await orgWithPaidTicketType({ capacity: 2 })
    const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }
    const first = await buy(buyer, org, { tickets: mixedTickets(org) })
    await moveEvent(org.owner, org.id, {
      startsAt: new Date('2099-06-20T06:00Z'),
      endsAt: new Date('2099-06-20T14:00Z'),
    })
    await call(event.startCheckoutAgain, { code: org.code }, { context: buyer })

    expect(org.payments.checkouts).toMatchObject([
      { status: 'expired' },
      { status: 'open', items: first.items },
    ])
    const pending = (await salesOf(org)).registrations.filter((row) => row.status === 'pending')
    expect(pending).toHaveLength(3)
    expect(pending.find((row) => row.personId)?.ticketTypeId).toBe(org.ticketTypeId)
    expect(await ticketTypesOf(buyer, org.id)).toMatchObject([
      { registeredCount: 1 },
      { registeredCount: 2 },
    ])
  })

  it('expires the old Checkout, cancels its Order and frees its place, then holds a new one on a new Checkout', async () => {
    const { org, checkout, startAgain } = await leftUnpaid({ capacity: 1 })

    const { checkoutUrl } = await startAgain()

    const [old, again, ...more] = org.payments.checkouts
    expect(more).toEqual([])
    expect(old).toMatchObject({ checkoutId: checkout.checkoutId, status: 'expired' })
    expect(again).toMatchObject({
      url: checkoutUrl,
      status: 'open',
      accountId: org.accountId,
      items: [{ name: 'Tech Summit: VIP', priceCents: 12100, vatRateBp: 2100 }],
    })
    expect(again?.orderId).not.toBe(checkout.orderId)
    const sales = await salesOf(org)
    const byOrder = (rows: { orderId: string; status: string }[]) =>
      Object.fromEntries(rows.map((row) => [row.orderId, row.status]))
    const statusById = Object.fromEntries(sales.orders.map((row) => [row.id, row.status]))
    expect(statusById).toEqual({
      [checkout.orderId]: 'cancelled',
      [again?.orderId ?? '']: 'pending',
    })
    expect(byOrder(sales.registrations)).toEqual(statusById)
    expect(byOrder(sales.payments)).toEqual({ ...statusById, [checkout.orderId]: 'expired' })
    expect(sales.payments.find((row) => row.status === 'pending')?.providerCheckoutId).toBe(
      again?.checkoutId,
    )
    expect(sales.registeredCount).toBe(1)
  })

  it.each([
    'before the old Order is released',
    'after the new Checkout started',
  ] as const)('frees the old place once and keeps the new Order when Stripe reports the old Checkout expired %s', async (when) => {
    const { org, checkout, startAgain } = await leftUnpaid({ capacity: 2 })
    await buy(await signedInPerson('Other'), org)
    const mailer = new InMemoryMailer()
    const reportExpired = () =>
      deliverStripeWebhook(checkoutExpired(org.accountId, checkout.checkoutId), mailer)
    if (when === 'before the old Order is released') {
      const expire = org.payments.expireCheckout.bind(org.payments)
      vi.spyOn(org.payments, 'expireCheckout').mockImplementationOnce(async (...args) => {
        const answer = await expire(...args)
        await reportExpired()
        return answer
      })
    }

    const { checkoutUrl } = await startAgain()
    await reportExpired()

    const sales = await salesOf(org)
    const again = org.payments.checkouts.find((created) => created.url === checkoutUrl)
    const of = (orderId: string | undefined) => ({
      order: sales.orders.find((row) => row.id === orderId)?.status,
      registration: sales.registrations.find((row) => row.orderId === orderId)?.status,
      payment: sales.payments.find((row) => row.orderId === orderId)?.status,
    })
    expect(of(checkout.orderId)).toEqual({
      order: 'cancelled',
      registration: 'cancelled',
      payment: 'expired',
    })
    expect(of(again?.orderId)).toEqual({
      order: 'pending',
      registration: 'pending',
      payment: 'pending',
    })
    expect(sales.registeredCount).toBe(2)
  })

  it('answers ALREADY_REGISTERED and creates nothing when the old Checkout was paid first', async () => {
    const { org, checkout, startAgain } = await leftUnpaid()
    org.payments.pay(org.accountId, checkout.checkoutId)
    const before = await salesOf(org)

    await expect(startAgain()).rejects.toMatchObject({ code: 'ALREADY_REGISTERED', defined: true })

    expect(org.payments.checkouts).toHaveLength(1)
    expect(await salesOf(org)).toEqual(before)
  })

  it('answers ALREADY_REGISTERED when the payment is recorded while starting again', async () => {
    const { org, checkout, startAgain } = await leftUnpaid()
    const expire = org.payments.expireCheckout.bind(org.payments)
    vi.spyOn(org.payments, 'expireCheckout').mockImplementationOnce(async (...args) => {
      const answer = await expire(...args)
      const paid = checkoutCompleted(org.accountId, checkout.checkoutId)
      await deliverStripeWebhook(paid, new InMemoryMailer())
      return answer
    })

    await expect(startAgain()).rejects.toMatchObject({ code: 'ALREADY_REGISTERED' })

    expect(org.payments.checkouts).toHaveLength(1)
    expect((await salesOf(org)).orders).toMatchObject([{ status: 'completed' }])
  })

  it('expires a Checkout Stripe creates after its Order was started again, so only the new one can be paid', async () => {
    const org = await orgWithPaidTicketType()
    const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }
    let again: { checkoutUrl: string | null } | undefined
    org.payments.whileCreating(async () => {
      again = await call(event.startCheckoutAgain, { code: org.code }, { context: buyer })
    })

    await expect(
      placeOrder(buyer, {
        code: org.code,
        tickets: [{ ticketTypeId: org.paidTicketTypeId, admits: wholeEvent, quantity: 1 }],
      }),
    ).rejects.toThrow()

    const [restarted, late, ...more] = org.payments.checkouts
    expect(more).toEqual([])
    expect(restarted).toMatchObject({ url: again?.checkoutUrl, status: 'open' })
    expect(late?.status).toBe('expired')
    const sales = await salesOf(org)
    expect(sales.payments.filter((row) => row.status === 'pending')).toEqual([
      expect.objectContaining({ providerCheckoutId: restarted?.checkoutId }),
    ])
    expect(sales.registeredCount).toBe(1)
  })

  it('carries the terms accepted on the old Order over to the new one and its Checkout', async () => {
    const { org, startAgain } = await leftUnpaid({}, terms)

    await startAgain()

    const [old, again] = org.payments.checkouts
    expect(again?.termsAgreement).toBe(
      'By paying you agree to the [terms](https://acme.example/terms).',
    )
    const { orders } = await salesOf(org)
    expect(orders.find((row) => row.id === old?.orderId)?.status).toBe('cancelled')
    expect(orders.find((row) => row.id === again?.orderId)).toMatchObject({
      status: 'pending',
      acceptedTermsUrl: terms,
    })
  })

  it.each([
    true,
    false,
  ])('asks again whether the buyer needs an invoice: %s', async (needsInvoice) => {
    const { org, buyer } = await leftUnpaid()

    await call(event.startCheckoutAgain, { code: org.code, needsInvoice }, { context: buyer })

    expect(org.payments.checkouts.at(-1)).toMatchObject({ status: 'open', needsInvoice })
  })

  it('starts again with no terms when the Org removed them since', async () => {
    const { org, startAgain } = await leftUnpaid({}, terms)
    await setTermsUrl(org, null)

    await startAgain()

    const again = org.payments.checkouts.at(-1)
    expect(again?.termsAgreement).toBeNull()
    expect((await salesOf(org)).orders.find((row) => row.id === again?.orderId)).toMatchObject({
      status: 'pending',
      acceptedTermsUrl: null,
    })
  })

  it.each([
    ['changed', terms],
    ['added', null],
  ])('refuses with TERMS_NOT_ACCEPTED when the Org %s its terms since, freeing the place so the buyer can accept them and buy', async (_, accepted) => {
    const { org, buyer, startAgain } = await leftUnpaid({ capacity: 1 }, accepted)
    const newTerms = 'https://acme.example/new-terms'
    await setTermsUrl(org, newTerms)

    await expect(startAgain()).rejects.toMatchObject({ code: 'TERMS_NOT_ACCEPTED', defined: true })

    expect(org.payments.checkouts).toMatchObject([{ status: 'expired' }])
    expect(await salesOf(org)).toMatchObject({
      orders: [{ status: 'cancelled' }],
      registeredCount: 0,
    })
    expect((await viewOf(buyer, org.code)).viewer?.paymentPending).toBe(false)
    await buy(buyer, org, { acceptedTermsUrl: newTerms })
    expect((await salesOf(org)).orders.find((row) => row.status === 'pending')).toMatchObject({
      acceptedTermsUrl: newTerms,
    })
  })

  it.each([
    [
      'can’t take payments',
      (org: PaidOrg) => org.payments.update(org.accountId, { state: 'restricted' }),
    ],
    ['is gone', (org: PaidOrg) => org.payments.accounts.delete(org.accountId)],
    ['is disconnected', disconnectStripe],
  ])('refuses with ORGANIZER_CANNOT_TAKE_PAYMENTS and frees the place when the Org’s Stripe account %s', async (_, breakStripe) => {
    const { org, buyer, checkout, startAgain } = await leftUnpaid({ capacity: 1 })
    await breakStripe(org)

    await expect(startAgain()).rejects.toMatchObject({
      code: 'ORGANIZER_CANNOT_TAKE_PAYMENTS',
      defined: true,
    })

    expect(await call(event.getTickets, { code: org.code }, { context: buyer })).toMatchObject({
      checkout: null,
      tickets: [],
      supportEmail: null,
    })
    expect(
      (await call(event.listPersonal, { section: 'upcoming' }, { context: buyer })).items,
    ).toEqual([])
    const returning = await call(
      event.getTickets,
      { code: org.code, orderId: checkout.orderId },
      { context: buyer },
    )
    expect(returning.checkout?.status).not.toBe('pending')
    expect(returning.supportEmail).toBeNull()
    const sales = await salesOf(org)
    expect(sales.registeredCount).toBe(0)
    expect(sales.registrations.every((row) => row.status === 'cancelled')).toBe(true)
    expect((await viewOf(buyer, org.code)).viewer?.paymentPending).toBe(false)
  })

  it('still records the payment when the old Checkout was paid before its Stripe account was gone', async () => {
    const org = await orgWithPaidTicketType()
    const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }
    const checkout = await buy(buyer, org, { tickets: mixedTickets(org) })
    const startAgain = () => call(event.startCheckoutAgain, { code: org.code }, { context: buyer })
    org.payments.pay(org.accountId, checkout.checkoutId)
    org.payments.accounts.delete(org.accountId)

    await expect(startAgain()).rejects.toMatchObject({ code: 'ORGANIZER_CANNOT_TAKE_PAYMENTS' })
    await deliverStripeWebhook(
      checkoutCompleted(org.accountId, checkout.checkoutId),
      new InMemoryMailer(),
    )

    expect(await salesOf(org)).toMatchObject({
      orders: [{ status: 'completed' }],
      payments: [{ status: 'succeeded' }],
      registrations: [{ status: 'cancelled' }, { status: 'cancelled' }, { status: 'cancelled' }],
      registeredCount: 0,
    })
  })

  it('starts again while the Event is running', async () => {
    const { org, startAgain } = await leftUnpaid()
    await moveEvent(org.owner, org.id, running)

    await startAgain()

    expect(org.payments.checkouts).toMatchObject([{ status: 'expired' }, { status: 'open' }])
  })

  it('refuses once the Event has ended with REGISTRATION_CLOSED, keeping the open Checkout payable', async () => {
    const { org, startAgain } = await leftUnpaid()
    await moveEvent(org.owner, org.id, past)

    await expect(startAgain()).rejects.toMatchObject({ code: 'REGISTRATION_CLOSED', defined: true })

    expect(org.payments.checkouts).toMatchObject([{ status: 'open' }])
    expect(await salesOf(org)).toMatchObject({
      orders: [{ status: 'pending' }],
      registeredCount: 1,
    })
  })

  it('refuses once the Event is Cancelled with REGISTRATION_CLOSED', async () => {
    const { org, startAgain } = await leftUnpaid()
    await cancelEvent(org.owner, org, org.current.version)

    await expect(startAgain()).rejects.toMatchObject({ code: 'REGISTRATION_CLOSED', defined: true })
  })

  it('answers NOT_FOUND for a Person with no Checkout in progress', async () => {
    const org = await orgWithPaidTicketType()
    const visitor = { ...(await signedInPerson('Visitor')), payments: org.payments }

    await expect(
      call(event.startCheckoutAgain, { code: org.code }, { context: visitor }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(org.payments.checkouts).toEqual([])
  })

  it('leaves another buyer’s Checkout alone', async () => {
    const { org, checkout } = await leftUnpaid()
    const other = await signedInPerson('Other')
    await buy(other, org)

    await call(
      event.startCheckoutAgain,
      { code: org.code },
      { context: { ...other, payments: org.payments } },
    )

    expect(org.payments.checkouts[0]).toMatchObject({
      checkoutId: checkout.checkoutId,
      status: 'open',
    })
    expect((await salesOf(org)).orders.find((row) => row.id === checkout.orderId)?.status).toBe(
      'pending',
    )
  })
})

describe('an Event with pending payments', () => {
  const statusOf = async (org: PaidOrg) => (await viewOf(org.owner, org.code)).event.status

  it('expires every open Checkout for it when cancelled, then cancels its pending and active Registrations and pending Orders, leaving the Org’s other Event alone', async () => {
    const org = await orgWithPaidTicketType()
    const payer = await signedInPerson('Payer')
    const paid = await buy(payer, org)
    org.payments.pay(org.accountId, paid.checkoutId)
    await deliverStripeWebhook(
      checkoutCompleted(org.accountId, paid.checkoutId),
      new InMemoryMailer(),
    )
    const first = await signedInPerson('First')
    const open = [await buy(first, org), await buy(await signedInPerson('Second'), org)]
    const otherEvent = await publish(
      org.owner,
      org.slug,
      await call(event.create, { orgSlug: org.slug, event: summit }, { context: org.owner }),
    )
    const otherTicketType = await call(
      event.addTicketType,
      {
        orgSlug: org.slug,
        code: otherEvent.shortCode,
        ticketType: { ...vip, ...alwaysOnSale, capacity: null },
      },
      { context: org.owner },
    )
    const elsewhere = await buy(first, {
      ...org,
      code: otherEvent.shortCode,
      paidTicketTypeId: otherTicketType.id,
    })
    const expire = org.payments.expireCheckout.bind(org.payments)
    const statusesWhenExpiring: string[] = []
    vi.spyOn(org.payments, 'expireCheckout').mockImplementation(async (...args) => {
      statusesWhenExpiring.push(await statusOf(org))
      return expire(...args)
    })

    await cancelEvent(org.owner, org, org.current.version)

    expect(statusesWhenExpiring).toEqual(['published', 'published'])
    expect(
      Object.fromEntries(org.payments.checkouts.map((row) => [row.orderId, row.status])),
    ).toEqual({
      [paid.orderId]: 'paid',
      ...Object.fromEntries(open.map((row) => [row.orderId, 'expired'])),
      [elsewhere.orderId]: 'open',
    })
    const sales = await salesOf(org)
    expect(Object.fromEntries(sales.orders.map((row) => [row.id, row.status]))).toEqual({
      [paid.orderId]: 'completed',
      ...Object.fromEntries(open.map((row) => [row.orderId, 'cancelled'])),
    })
    expect(sales.registrations.map((row) => row.status)).toEqual([
      'cancelled',
      'cancelled',
      'cancelled',
    ])
    expect(Object.fromEntries(sales.payments.map((row) => [row.orderId, row.status]))).toEqual({
      [paid.orderId]: 'succeeded',
      ...Object.fromEntries(open.map((row) => [row.orderId, 'expired'])),
      [elsewhere.orderId]: 'pending',
    })
    expect(sales.registeredCount).toBe(0)
    expect(org.mailer.sent.flatMap((sent) => sent.to)).toEqual([{ email: await emailOf(payer) }])
  })

  it.each([
    ['is outdated', 'EVENT_CONFLICT', async () => {}],
    [
      'comes after the Event started',
      'EVENT_STARTED',
      (org: PaidOrg) =>
        moveEvent(org.owner, org.id, { startsAt: past.startsAt, endsAt: new Date('2099-05-20') }),
    ],
  ] as const)('keeps its Checkouts open when a cancel %s', async (_, code, arrange) => {
    const org = await orgWithPaidTicketType()
    await buy(await signedInPerson('Buyer'), org)
    await arrange(org)
    const loaded = await call(
      event.get,
      { orgSlug: org.slug, code: org.code },
      { context: org.owner },
    )
    const version = code === 'EVENT_CONFLICT' ? loaded.version + 1 : loaded.version

    await expect(cancelEvent(org.owner, org, version)).rejects.toMatchObject({ code })

    expect(org.payments.checkouts).toMatchObject([{ status: 'open' }])
    expect(await salesOf(org)).toMatchObject({
      orders: [{ status: 'pending' }],
      registeredCount: 1,
    })
  })

  it('stays Published with its pending rows when Stripe fails to expire a Checkout', async () => {
    const org = await orgWithPaidTicketType()
    await buy(await signedInPerson('Buyer'), org)
    vi.spyOn(org.payments, 'expireCheckout').mockRejectedValueOnce(new Error('Stripe is down'))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    await expect(cancelEvent(org.owner, org, org.current.version)).rejects.toThrow('Stripe is down')

    log.mockRestore()
    expect(await statusOf(org)).toBe('published')
    expect(await salesOf(org)).toMatchObject({
      orders: [{ status: 'pending' }],
      registrations: [{ status: 'pending' }],
      payments: [{ status: 'pending' }],
      registeredCount: 1,
    })
  })

  it('also expires the Checkout of a buyer who arrives while the cancel is expiring the others', async () => {
    const org = await orgWithPaidTicketType()
    await buy(await signedInPerson('Buyer'), org)
    const late = await signedInPerson('Late')
    const expire = org.payments.expireCheckout.bind(org.payments)
    vi.spyOn(org.payments, 'expireCheckout').mockImplementationOnce(async (...args) => {
      await buy(late, org)
      return expire(...args)
    })

    await cancelEvent(org.owner, org, org.current.version)

    expect(org.payments.checkouts).toMatchObject([{ status: 'expired' }, { status: 'expired' }])
    const sales = await salesOf(org)
    expect(sales.orders.map((row) => row.status)).toEqual(['cancelled', 'cancelled'])
    expect(sales.payments.map((row) => row.status)).toEqual(['expired', 'expired'])
    expect(sales.registeredCount).toBe(0)
  })

  it('expires a Checkout Stripe creates after the Event was cancelled', async () => {
    const org = await orgWithPaidTicketType()
    const buyer = { ...(await signedInPerson('Buyer')), payments: org.payments }
    org.payments.whileCreating(() => cancelEvent(org.owner, org, org.current.version))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    await expect(register(buyer, org.code, org.paidTicketTypeId)).rejects.toThrow()

    log.mockRestore()
    expect(org.payments.checkouts).toMatchObject([{ status: 'expired' }])
    expect(await salesOf(org)).toMatchObject({
      orders: [{ status: 'cancelled' }],
      registrations: [{ status: 'cancelled' }],
      payments: [{ status: 'cancelled', providerCheckoutId: null }],
      registeredCount: 0,
    })
  })

  it('can’t go back to Draft until the pending Registration is gone', async () => {
    const org = await orgWithPaidTicketType()
    const checkout = await buy(await signedInPerson('Buyer'), org)
    const toDraft = () =>
      call(
        event.changeStatus,
        { orgSlug: org.slug, code: org.code, version: org.current.version, status: 'draft' },
        { context: org.owner },
      )

    await expect(toDraft()).rejects.toMatchObject({
      code: 'EVENT_HAS_REGISTRATIONS',
      defined: true,
    })
    expect(await statusOf(org)).toBe('published')

    await deliverStripeWebhook(
      checkoutExpired(org.accountId, checkout.checkoutId),
      new InMemoryMailer(),
    )
    await expect(toDraft()).resolves.toMatchObject({ status: 'draft' })
  })
})
