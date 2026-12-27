import { createFileRoute } from '@tanstack/react-router'
import { env } from '#/env'
import { handleStripeWebhook } from '#/modules/event/checkout-webhook.server'
import { currentRequestScope } from '#/request-scope.server'

/** Stripe's Connect webhook endpoint: events on the Orgs' connected accounts. */
export const Route = createFileRoute('/api/stripe/webhook')({
  server: {
    handlers: {
      POST: ({ request }) => {
        const webhookSecret = env.STRIPE_WEBHOOK_SECRET
        if (!webhookSecret) return new Response('Not Found', { status: 404 })
        const scope = currentRequestScope()
        return handleStripeWebhook(request, {
          db: scope.getDb(),
          auth: scope.getAuth(),
          mailer: scope.mailer,
          imageUrl: scope.imageUrl,
          payments: scope.payments,
          baseUrl: scope.baseUrl,
          webhookSecret,
        })
      },
    },
  },
})
