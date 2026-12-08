import { readStripeWebhook } from '@venuta/adapters/payments'
import { completeCheckout, type Mailer } from '@venuta/core'
import type { Db } from '@venuta/db'
import { sendAfterCommit } from '#/modules/event/send-after-commit'

/**
 * Handles a delivery to Stripe's Connect webhook endpoint: a paid Checkout
 * makes its Registration active and emails the attendee. Answers 200 to any
 * verified delivery, so Stripe stops retrying, and 400 to a bad signature.
 */
export async function handleStripeWebhook(
  request: Request,
  services: { db: Db; mailer: Mailer; baseUrl: string; webhookSecret: string },
): Promise<Response> {
  const delivery = await readStripeWebhook(
    await request.text(),
    request.headers.get('stripe-signature'),
    services.webhookSecret,
  )
  if (!delivery.verified) return new Response('Invalid signature', { status: 400 })
  const registered = delivery.completed && (await completeCheckout(services.db, delivery.completed))
  if (registered) {
    await sendAfterCommit(
      `Registration email for Checkout ${delivery.completed?.checkoutId}`,
      async (emails) => {
        await services.mailer.send(
          await emails.registrationEmail({
            to: registered.email,
            event: registered.event,
            baseUrl: services.baseUrl,
          }),
        )
      },
    )
  }
  return new Response(null, { status: 200 })
}
