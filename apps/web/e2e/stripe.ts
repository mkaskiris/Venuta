import { createHmac } from 'node:crypto'
import { type APIRequestContext, expect } from '@playwright/test'

type CheckoutSession = {
  id: string
  status: string
  payment_intent: string | null
  invoice: string | null
  invoice_creation: { enabled: boolean } | null
}

async function stripeApi<T>(path: string, accountId: string, form?: Record<string, string>) {
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: form ? 'POST' : 'GET',
    headers: {
      authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
      'stripe-account': accountId,
    },
    body: form ? new URLSearchParams(form) : null,
  })
  if (!response.ok) throw new Error(`Stripe: ${response.status} ${await response.text()}`)
  return (await response.json()) as T
}

const readSession = (checkoutId: string, accountId: string) =>
  stripeApi<CheckoutSession>(`checkout/sessions/${checkoutId}`, accountId)

/**
 * Delivers the event `type` about `object` on `accountId` to the app's webhook
 * endpoint, as `stripe listen` would: signed with the app's STRIPE_WEBHOOK_SECRET.
 * Stripe can't reach a local app, and CI has no Stripe CLI.
 */
export async function deliverEvent(
  request: APIRequestContext,
  type: string,
  accountId: string,
  object: { id: string },
) {
  const payload = JSON.stringify({
    id: `evt_e2e_${type}_${object.id}`,
    object: 'event',
    type,
    account: accountId,
    data: { object },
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

/**
 * Delivers `checkout.session.completed` for the paid Checkout Session at
 * `checkoutUrl`, with the session as Stripe has it, and returns its payment's id.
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
  if (!session?.payment_intent) throw new Error(`Checkout Session ${checkoutId} has no payment`)
  await deliverEvent(request, 'checkout.session.completed', accountId, session)
  return session.payment_intent
}

/**
 * Refunds `amountCents` of the payment `paymentId` in Stripe, as an organizer
 * would in its Dashboard, and delivers the `refund.created` Stripe sends for it.
 */
export async function refundInStripe(
  request: APIRequestContext,
  {
    accountId,
    paymentId,
    amountCents,
  }: { accountId: string; paymentId: string; amountCents: number },
) {
  const refund = await stripeApi<{ id: string }>('refunds', accountId, {
    payment_intent: paymentId,
    amount: String(amountCents),
  })
  await deliverEvent(request, 'refund.created', accountId, refund)
}
