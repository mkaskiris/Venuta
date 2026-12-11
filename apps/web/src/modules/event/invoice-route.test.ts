import { createRequestHandler, defaultRenderHandler } from '@tanstack/react-router/ssr/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { runInRequestScope } from '#/request-scope.server'
import { getRouter } from '#/router'
import { createTestAuth, signedInPerson, testBaseUrl, testContext } from '#/testing/auth'
import { orgWithPaidTicketType } from '#/testing/event'
import { buyInvoiced } from '#/testing/payments'

// Start keeps the request in storage only its own server entry can fill, and Vitest runs without it.
const request = vi.hoisted(() => ({ headers: new Headers() }))
vi.mock('@tanstack/react-start/server', () => ({ getRequestHeaders: () => request.headers }))
// The router imports every route, and the webhook's reads the server's environment, which tests don't set.
vi.mock('#/env', () => ({ env: {} }))

/** The app's response to a visit to `path`, through its router. */
function visit(path: string, context: ORPCContext) {
  request.headers = context.headers
  const handle = createRequestHandler({
    createRouter: getRouter,
    request: new Request(`${testBaseUrl}${path}`, { headers: context.headers }),
  })
  return runInRequestScope({ ...context, close: async () => {} }, () =>
    handle(defaultRenderHandler),
  )
}

describe('the invoice address', () => {
  let path: string
  let invoiceId: string
  let buyer: ORPCContext
  let payments: ORPCContext['payments']

  beforeEach(async () => {
    const org = await orgWithPaidTicketType()
    payments = org.payments
    buyer = { ...(await signedInPerson('Buyer')), payments }
    const bought = await buyInvoiced(buyer, org)
    invoiceId = bought.invoiceId
    path = `/registrations/${bought.registrationId}/invoice`
  })

  it('redirects the attendee to Stripe’s hosted invoice page', async () => {
    const response = await visit(path, buyer)

    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe(`https://invoice.stripe.test/i/${invoiceId}`)
  })

  it('is not found for another Person', async () => {
    const response = await visit(path, { ...(await signedInPerson('Other')), payments })

    expect(response.status).toBe(404)
    expect(response.headers.get('location')).toBeNull()
  })

  it('sends a signed-out visitor to sign in, and back afterwards', async () => {
    const response = await visit(path, { ...testContext(createTestAuth()), payments })

    expect(response.status).toBe(307)
    const location = new URL(response.headers.get('location') ?? '', testBaseUrl)
    expect(location.pathname).toBe('/sign-in')
    expect(location.searchParams.get('redirect')).toBe(path)
  })
})
