import { randomUUID } from 'node:crypto'
import Stripe from 'stripe'
import { afterAll, describe, expect, it } from 'vitest'
import { paymentAccountOf, StripePayments } from './stripe-payments.ts'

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

  it("answers PAYMENT_ACCOUNT_UNREACHABLE for an account that is not this platform's", async () => {
    expect(await payments.readAccount('acct_1NoSuchAccount00')).toEqual({
      ok: false,
      reason: 'PAYMENT_ACCOUNT_UNREACHABLE',
    })
  })
})
