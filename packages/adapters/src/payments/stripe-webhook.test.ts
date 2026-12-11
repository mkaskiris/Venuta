import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { readStripeWebhook } from './stripe-webhook.ts'

const secret = 'whsec_adapter_test'

/** Stripe's documented signature: HMAC-SHA256 of `${timestamp}.${payload}`. */
function sign(payload: string, key = secret, at = Math.floor(Date.now() / 1000)) {
  const signature = createHmac('sha256', key).update(`${at}.${payload}`).digest('hex')
  return `t=${at},v1=${signature}`
}

function delivery(type: string, account: string | undefined, object: Record<string, unknown>) {
  return JSON.stringify({ id: 'evt_1', object: 'event', type, account, data: { object } })
}

const session = {
  id: 'cs_test_1',
  object: 'checkout.session',
  payment_intent: 'pi_1',
  invoice: null,
}

describe('readStripeWebhook', () => {
  it('reads a completed Checkout on a connected account', async () => {
    const payload = delivery('checkout.session.completed', 'acct_1', session)

    expect(await readStripeWebhook(payload, sign(payload), secret)).toEqual({
      verified: true,
      checkout: {
        type: 'completed',
        accountId: 'acct_1',
        checkoutId: 'cs_test_1',
        paymentId: 'pi_1',
        invoiceId: null,
      },
      refund: null,
    })
  })

  it('reads the invoice of a completed Checkout that has one', async () => {
    const payload = delivery('checkout.session.completed', 'acct_1', {
      ...session,
      invoice: 'in_1',
    })

    expect(await readStripeWebhook(payload, sign(payload), secret)).toMatchObject({
      checkout: { invoiceId: 'in_1' },
    })
  })

  it('reads an expired Checkout on a connected account', async () => {
    const payload = delivery('checkout.session.expired', 'acct_1', {
      ...session,
      payment_intent: null,
    })

    expect(await readStripeWebhook(payload, sign(payload), secret)).toEqual({
      verified: true,
      checkout: { type: 'expired', accountId: 'acct_1', checkoutId: 'cs_test_1' },
      refund: null,
    })
  })

  it.each([
    'refund.created',
    'refund.updated',
    'refund.failed',
  ])('reads the refund a %s on a connected account names', async (type) => {
    const payload = delivery(type, 'acct_1', { id: 're_1', object: 'refund', amount: 5000 })

    expect(await readStripeWebhook(payload, sign(payload), secret)).toEqual({
      verified: true,
      checkout: null,
      refund: { accountId: 'acct_1', refundId: 're_1' },
    })
  })

  it.each([
    ['another type of event', delivery('checkout.session.async_payment_failed', 'acct_1', session)],
    ["the platform's own account", delivery('checkout.session.completed', undefined, session)],
    [
      "an expiry on the platform's own account",
      delivery('checkout.session.expired', undefined, session),
    ],
    [
      "a refund on the platform's own account",
      delivery('refund.updated', undefined, { id: 're_1', object: 'refund' }),
    ],
  ])('verifies, then ignores, %s', async (_, payload) => {
    expect(await readStripeWebhook(payload, sign(payload), secret)).toEqual({
      verified: true,
      checkout: null,
      refund: null,
    })
  })

  it.each([
    ['no signature', null],
    ['another secret', sign(delivery('x', 'acct_1', session), 'whsec_other')],
    ['a signature for another payload', sign('{}')],
    ['an old signature', sign(delivery('x', 'acct_1', session), secret, 1_000_000_000)],
  ])('refuses %s', async (_, signature) => {
    const payload = delivery('x', 'acct_1', session)

    expect(await readStripeWebhook(payload, signature, secret)).toEqual({ verified: false })
  })
})
