import { createHmac } from 'node:crypto'
import type { InMemoryMailer } from '@venuta/core/testing'
import { handleStripeWebhook } from '#/modules/event/checkout-webhook.server'
import { testBaseUrl } from './auth'
import { testDb } from './db'

/** The webhook endpoint's secret in tests. */
const webhookSecret = 'whsec_test_secret'

/** A `checkout.session.completed` delivery for the Checkout `checkoutId` on `accountId`. */
export function checkoutCompleted(
  accountId: string,
  checkoutId: string,
  paid: { paymentId?: string; invoiceId?: string | null } = {},
) {
  return JSON.stringify({
    id: `evt_${checkoutId}`,
    object: 'event',
    type: 'checkout.session.completed',
    account: accountId,
    data: {
      object: {
        id: checkoutId,
        object: 'checkout.session',
        payment_intent: paid.paymentId ?? `pi_${checkoutId}`,
        invoice: paid.invoiceId ?? null,
      },
    },
  })
}

/** A `checkout.session.expired` delivery for the Checkout `checkoutId` on `accountId`. */
export function checkoutExpired(accountId: string, checkoutId: string) {
  return JSON.stringify({
    id: `evt_expired_${checkoutId}`,
    object: 'event',
    type: 'checkout.session.expired',
    account: accountId,
    data: {
      object: { id: checkoutId, object: 'checkout.session', payment_intent: null, invoice: null },
    },
  })
}

/**
 * Delivers `payload` to the Stripe webhook endpoint, signed as Stripe documents
 * it (HMAC-SHA256 of `${timestamp}.${payload}`) with `secret`.
 */
export function deliverStripeWebhook(
  payload: string,
  mailer: InMemoryMailer,
  secret = webhookSecret,
) {
  const at = Math.floor(Date.now() / 1000)
  const signature = createHmac('sha256', secret).update(`${at}.${payload}`).digest('hex')
  const request = new Request(`${testBaseUrl}/api/stripe/webhook`, {
    method: 'POST',
    headers: { 'stripe-signature': `t=${at},v1=${signature}` },
    body: payload,
  })
  return handleStripeWebhook(request, {
    db: testDb(),
    mailer,
    baseUrl: testBaseUrl,
    webhookSecret,
  })
}
