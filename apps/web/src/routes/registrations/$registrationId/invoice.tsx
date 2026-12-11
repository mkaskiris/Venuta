import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { isCode } from '#/lib/orpc-errors'
import { toSignIn } from '#/lib/redirect'
import { client } from '#/orpc/client'

/**
 * Sends the Person whose Registration it is to Stripe's hosted page for its
 * invoice. Asks Stripe on every visit, as Stripe's links expire.
 */
export const Route = createFileRoute('/registrations/$registrationId/invoice')({
  ssr: 'data-only',
  loader: async ({ params: { registrationId }, location }) => {
    const { url } = await client.event.invoiceUrl({ registrationId }).catch((error) => {
      if (isCode(error, 'UNAUTHORIZED')) throw toSignIn(location)
      if (isCode(error, 'NOT_FOUND')) throw notFound()
      throw error
    })
    throw redirect({ href: url })
  },
})
