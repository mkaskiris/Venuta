import { randomUUID } from 'node:crypto'
import Stripe from 'stripe'
import { afterAll, describe, expect, it } from 'vitest'
import { paymentAccountOf, refundOf, StripePayments } from './stripe-payments.ts'

type Account = Stripe.V2.Core.Account

function account(cardPayments: string, entries: { from: string; due: string }[]): Account {
  return {
    display_name: 'Acme',
    defaults: { currency: 'eur' },
    configuration: { merchant: { capabilities: { card_payments: { status: cardPayments } } } },
    requirements: {
      entries: entries.map(({ from, due }) => ({
        awaiting_action_from: from,
        minimum_deadline: { status: due },
      })),
    },
  } as unknown as Account
}

describe('paymentAccountOf', () => {
  it.each([
    [
      'active card payments',
      account('active', [{ from: 'user', due: 'eventually_due' }]),
      'can_take_payments',
    ],
    [
      'details the owner still owes',
      account('restricted', [{ from: 'user', due: 'currently_due' }]),
      'onboarding_incomplete',
    ],
    [
      'overdue details',
      account('restricted', [{ from: 'user', due: 'past_due' }]),
      'onboarding_incomplete',
    ],
    [
      'details Stripe is reviewing',
      account('pending', [{ from: 'stripe', due: 'currently_due' }]),
      'restricted',
    ],
    ['nothing owed but inactive', account('rejected', []), 'restricted'],
  ])('maps an account with %s to %s', (_, input, state) => {
    expect(paymentAccountOf(input)).toEqual({ state, defaultCurrency: 'eur', displayName: 'Acme' })
  })
})

describe('refundOf', () => {
  const refund = (status: string | null, paymentIntent: unknown = 'pi_1') =>
    ({
      id: 're_1',
      object: 'refund',
      amount: 5000,
      status,
      payment_intent: paymentIntent,
      created: 1_780_000_000,
    }) as unknown as Stripe.Refund

  it.each([
    ['succeeded', 'succeeded'],
    ['pending', 'pending'],
    ['requires_action', 'pending'],
    [null, 'pending'],
    ['failed', 'failed'],
    ['canceled', 'failed'],
  ])('records a refund Stripe reports %s as %s, with Stripe’s amount and time', (status, recorded) => {
    expect(refundOf(refund(status))).toEqual({
      refundId: 're_1',
      paymentId: 'pi_1',
      amountCents: 5000,
      status: recorded,
      createdAt: new Date('2026-05-28T20:26:40Z'),
    })
  })

  it.each([
    ['an expanded payment', { id: 'pi_2' }, 'pi_2'],
    ['no payment', null, null],
  ])('reads the payment of a refund with %s', (_, paymentIntent, paymentId) => {
    expect(refundOf(refund('succeeded', paymentIntent)).paymentId).toBe(paymentId)
  })
})

describe('StripePayments.paymentUrl', () => {
  it.each([
    ['sk_test_key', 'https://dashboard.stripe.com/acct_1/test/payments/pi_1'],
    ['rk_test_key', 'https://dashboard.stripe.com/acct_1/test/payments/pi_1'],
    ['sk_live_key', 'https://dashboard.stripe.com/acct_1/payments/pi_1'],
    ['rk_live_key', 'https://dashboard.stripe.com/acct_1/payments/pi_1'],
  ])('with key %s opens the payment on the Org’s account at %s', (key, url) => {
    expect(new StripePayments(key).paymentUrl('acct_1', 'pi_1')).toBe(url)
  })
})

describe('StripePayments.invoiceUrl', () => {
  it.each([
    ['sk_test_key', 'https://dashboard.stripe.com/acct_1/test/invoices/in_1'],
    ['sk_live_key', 'https://dashboard.stripe.com/acct_1/invoices/in_1'],
  ])('with key %s opens the invoice on the Org’s account at %s', (key, url) => {
    expect(new StripePayments(key).invoiceUrl('acct_1', 'in_1')).toBe(url)
  })
})

const secretKey = process.env.STRIPE_SECRET_KEY
const onboarded = process.env.STRIPE_TEST_CONNECTED_ACCOUNT

// Against Stripe test mode. Fresh onboarding needs a real Stripe login, so
// "can take payments" is read from a pre-onboarded account.
describe.skipIf(!secretKey || !onboarded)('StripePayments in test mode', () => {
  // A skipped describe still runs its body, and Stripe throws on an empty key.
  const key = secretKey ?? 'sk_test_unset'
  const payments = new StripePayments(key)
  const stripe = new Stripe(key)
  const created: string[] = []

  afterAll(async () => {
    for (const id of created) {
      await stripe.v2.core.accounts.close(id, { applied_configurations: ['merchant'] })
    }
  })

  it('reads the pre-onboarded account as able to take payments, in euros', async () => {
    expect(await payments.readAccount(onboarded ?? '')).toEqual({
      ok: true,
      value: { state: 'can_take_payments', defaultCurrency: 'eur', displayName: expect.anything() },
    })
  })

  it('creates a full-dashboard merchant account Stripe collects fees and losses for, and links to its onboarding', async () => {
    const orgId = `org-${randomUUID()}`

    const result = await payments.createAccount({ id: orgId, name: 'Adapter test Org' }, 'NL')
    if (!result.ok) throw new Error(result.reason)
    const { accountId } = result.value
    created.push(accountId)
    const link = await payments.createOnboardingLink(accountId, {
      returnUrl: 'http://localhost:3000/orgs/acme/settings',
      refreshUrl: 'http://localhost:3000/orgs/acme/settings',
    })

    const stored = await stripe.v2.core.accounts.retrieve(accountId, {
      include: ['configuration.merchant', 'defaults', 'identity'],
    })
    expect(stored).toMatchObject({
      dashboard: 'full',
      identity: { country: 'NL' },
      display_name: 'Adapter test Org',
      metadata: { org_id: orgId },
      defaults: { responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' } },
      configuration: { merchant: { capabilities: { card_payments: expect.anything() } } },
    })
    expect(link).toEqual({ ok: true, value: { url: expect.stringMatching(/^https:\/\//) } })
    expect(await payments.readAccount(accountId)).toMatchObject({
      ok: true,
      value: { state: 'onboarding_incomplete' },
    })
  })

  it('creates a card-only Checkout on the account at the price, VAT included at its rate, expiring when told, with the terms agreement above the pay button', async () => {
    const accountId = onboarded ?? ''
    const expiresAt = new Date(Date.now() + 30 * 60_000)

    const result = await payments.createCheckout({
      accountId,
      orderId: 'order-adapter-test',
      items: [
        { name: 'Tech Summit: VIP', priceCents: 12100, vatRateBp: 2100 },
        { name: 'Tech Summit: VIP', priceCents: 12100, vatRateBp: 2100 },
        { name: 'Tech Summit: Student', priceCents: 1090, vatRateBp: 900 },
      ],
      currency: 'EUR',
      expiresAt,
      buyerEmail: 'ada@example.com',
      successUrl: 'http://localhost:3000/events/tech-summit-abcd2345/tickets',
      cancelUrl: 'http://localhost:3000/events/tech-summit-abcd2345',
      termsAgreement: 'By paying you agree to the [terms](https://acme.example/terms).',
      needsInvoice: false,
    })
    if (!result.ok) throw new Error(result.reason)
    const { checkoutId, url } = result.value
    const session = await stripe.checkout.sessions.retrieve(
      checkoutId,
      { expand: ['line_items.data.taxes'] },
      { stripeAccount: accountId },
    )
    await stripe.checkout.sessions.expire(checkoutId, {}, { stripeAccount: accountId })

    expect(url).toBe(session.url)
    expect(session).toMatchObject({
      mode: 'payment',
      currency: 'eur',
      amount_total: 25290,
      total_details: { amount_tax: 4290 },
      expires_at: Math.floor(expiresAt.getTime() / 1000),
      allowed_payment_method_types: ['card'],
      wallet_options: { link: { display: 'never' } },
      adaptive_pricing: { enabled: false },
      customer_email: 'ada@example.com',
      client_reference_id: 'order-adapter-test',
      success_url: 'http://localhost:3000/events/tech-summit-abcd2345/tickets',
      cancel_url: 'http://localhost:3000/events/tech-summit-abcd2345',
      custom_text: {
        submit: { message: 'By paying you agree to the [terms](https://acme.example/terms).' },
      },
      consent_collection: null,
      invoice_creation: { enabled: false },
      billing_address_collection: null,
    })
    expect(session.name_collection?.business?.enabled ?? false).toBe(false)
    expect(session.tax_id_collection?.enabled ?? false).toBe(false)
    const vip = expect.objectContaining({
      quantity: 1,
      amount_total: 12100,
      amount_tax: 2100,
      taxes: [
        expect.objectContaining({
          amount: 2100,
          rate: expect.objectContaining({ percentage: 21, inclusive: true, display_name: 'VAT' }),
        }),
      ],
    })
    expect(session.line_items?.data).toEqual([
      vip,
      vip,
      expect.objectContaining({ quantity: 1, amount_total: 1090, amount_tax: 90 }),
    ])
  })

  it('requires the company name and billing address on an invoiced Checkout, and asks for an optional VAT ID', async () => {
    const accountId = onboarded ?? ''

    const result = await payments.createCheckout({
      accountId,
      orderId: 'order-adapter-invoice',
      items: [{ name: 'Tech Summit: VIP', priceCents: 12100, vatRateBp: 2100 }],
      currency: 'EUR',
      expiresAt: new Date(Date.now() + 30 * 60_000),
      buyerEmail: 'ada@example.com',
      successUrl: 'http://localhost:3000/events/tech-summit-abcd2345/tickets',
      cancelUrl: 'http://localhost:3000/events/tech-summit-abcd2345',
      termsAgreement: null,
      needsInvoice: true,
    })
    if (!result.ok) throw new Error(result.reason)
    const { checkoutId } = result.value
    const onAccount = { stripeAccount: accountId }
    const session = await stripe.checkout.sessions.retrieve(checkoutId, {}, onAccount)
    await stripe.checkout.sessions.expire(checkoutId, {}, onAccount)

    expect(session).toMatchObject({
      invoice_creation: { enabled: true },
      name_collection: { business: { enabled: true, optional: false } },
      billing_address_collection: 'required',
      tax_id_collection: { enabled: true, required: 'never' },
    })
  })

  it('links the hosted page of an invoice on the account', async () => {
    const accountId = onboarded ?? ''
    const onAccount = { stripeAccount: accountId }
    const customer = await stripe.customers.create({ name: 'Adapter test buyer' }, onAccount)
    const draft = await stripe.invoices.create({ customer: customer.id }, onAccount)
    // Nothing is owed on an empty invoice, so finalizing it also marks it paid.
    await stripe.invoices.finalizeInvoice(draft.id, {}, onAccount)

    const found = await payments.readInvoiceUrl(accountId, draft.id)
    await stripe.customers.del(customer.id, {}, onAccount)

    expect(found).toEqual({
      ok: true,
      value: { url: expect.stringMatching(/^https:\/\/invoice\.stripe\.com\//) },
    })
  })

  it('expires an open Checkout so it can no longer be paid, and answers the same for one already expired', async () => {
    const accountId = onboarded ?? ''
    const result = await payments.createCheckout({
      accountId,
      orderId: 'order-adapter-expire',
      items: [{ name: 'Tech Summit: VIP', priceCents: 12100, vatRateBp: 2100 }],
      currency: 'EUR',
      expiresAt: new Date(Date.now() + 30 * 60_000),
      buyerEmail: 'ada@example.com',
      successUrl: 'http://localhost:3000/events/tech-summit-abcd2345/tickets',
      cancelUrl: 'http://localhost:3000/events/tech-summit-abcd2345',
      termsAgreement: null,
      needsInvoice: false,
    })
    if (!result.ok) throw new Error(result.reason)
    const { checkoutId } = result.value

    const first = await payments.expireCheckout(accountId, checkoutId)
    const again = await payments.expireCheckout(accountId, checkoutId)

    const unpaid = { ok: true, value: { paid: false } }
    expect([first, again]).toEqual([unpaid, unpaid])
    const session = await stripe.checkout.sessions.retrieve(
      checkoutId,
      {},
      { stripeAccount: accountId },
    )
    expect(session.status).toBe('expired')
  })

  it("answers PAYMENT_ACCOUNT_UNREACHABLE for an account that is not this platform's", async () => {
    expect(await payments.expireCheckout('acct_1NoSuchAccount00', 'cs_test_none')).toEqual({
      ok: false,
      reason: 'PAYMENT_ACCOUNT_UNREACHABLE',
    })
    expect(await payments.readAccount('acct_1NoSuchAccount00')).toEqual({
      ok: false,
      reason: 'PAYMENT_ACCOUNT_UNREACHABLE',
    })
  })
})
