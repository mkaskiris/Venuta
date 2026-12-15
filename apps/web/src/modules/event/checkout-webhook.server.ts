import { readStripeWebhook } from '@venuta/adapters/payments'
import {
  completeCheckout,
  expireCheckout,
  type Mailer,
  type Payments,
  recordRefund,
} from '@venuta/core'
import type { Db } from '@venuta/db'
import { sendAfterCommit } from '#/modules/event/send-after-commit'

/**
 * Handles a delivery to Stripe's Connect webhook endpoint: a paid Checkout
 * activates the Order’s tickets and emails the Buyer; an expired one gives
 * all places back; a refund is fetched from Stripe and recorded. Answers 200 to
 * any verified delivery, so Stripe stops retrying, and 400 to a bad signature.
 */
export async function handleStripeWebhook(
  request: Request,
  services: {
    db: Db
    mailer: Mailer
    payments: Payments
    baseUrl: string
    webhookSecret: string
  },
): Promise<Response> {
  const delivery = await readStripeWebhook(
    await request.text(),
    request.headers.get('stripe-signature'),
    services.webhookSecret,
  )
  if (!delivery.verified) return new Response('Invalid signature', { status: 400 })
  const { checkout, refund } = delivery
  if (refund) await recordRefund(services.db, services.payments, refund)
  if (checkout?.type === 'expired') await expireCheckout(services.db, checkout)
  const registered =
    checkout?.type === 'completed' && (await completeCheckout(services.db, checkout))
  if (registered) {
    await sendAfterCommit(
      `Registration email for Checkout ${checkout.checkoutId}`,
      async (emails) => {
        await services.mailer.send(
          await emails.registrationEmail({
            to: registered.email,
            event: registered.event,
            tickets: registered.tickets,
            paid: true,
            invoicedRegistrationId: registered.invoicedRegistrationId,
            baseUrl: services.baseUrl,
          }),
        )
      },
    )
  }
  return new Response(null, { status: 200 })
}
