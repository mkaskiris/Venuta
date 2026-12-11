import { createHmac } from 'node:crypto'
import { type APIRequestContext, expect } from '@playwright/test'

type CheckoutSession = {
  status: string
  invoice: string | null
  invoice_creation: { enabled: boolean } | null
}

async function readSession(checkoutId: string, accountId: string) {
  const response = await fetch(`https://api.stripe.com/v1/checkout/sessions/${checkoutId}`, {
    headers: {
      authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
      'stripe-account': accountId,
    },
  })
  if (!response.ok) throw new Error(`Stripe: ${response.status} ${await response.text()}`)
  return (await response.json()) as CheckoutSession
}

/**
 * Delivers `checkout.session.completed` for the paid Checkout Session at
 * `checkoutUrl` to the app's webhook endpoint, as `stripe listen` would: the
 * session as Stripe has it, signed with the app's STRIPE_WEBHOOK_SECRET.
 * Stripe can't reach a local app, and CI has no Stripe CLI.
 */
export async function deliverCheckoutCompleted(
  request: APIRequestContext,
  checkoutUrl: string,
  accountId: string,
) {
  const checkoutId = checkoutUrl.match(/\/(cs_test_[A-Za-z0-9]+)/)?.[1]
  if (!checkoutId) throw new Error(`No Checkout Session in ${checkoutUrl}`)
  let session: CheckoutSession | undefined
  // Stripe attaches the invoice often over 5s after the buyer is back, and only then sends its webhook.
  await expect
    .poll(
      async () => {
        session = await readSession(checkoutId, accountId)
        return (
          session.status === 'complete' && (!session.invoice_creation?.enabled || session.invoice)
        )
      },
      { timeout: 30_000 },
    )
    .toBeTruthy()
  const payload = JSON.stringify({
    id: `evt_e2e_${checkoutId}`,
    object: 'event',
    type: 'checkout.session.completed',
    account: accountId,
    data: { object: session },
  })
  const at = Math.floor(Date.now() / 1000)
  const signature = createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET ?? '')
    .update(`${at}.${payload}`)
    .digest('hex')
  const delivered = await request.post('/api/stripe/webhook', {
    headers: { 'stripe-signature': `t=${at},v1=${signature}`, 'content-type': 'application/json' },
    data: payload,
  })
  if (!delivered.ok()) throw new Error(`Webhook: ${delivered.status()}`)
}
