import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { createTestAuth, signedInPerson, testBaseUrl, testContext } from '#/testing/auth'
import { orgWithPaidTicketType } from '#/testing/event'
import { buyInvoiced } from '#/testing/payments'
import { visit, visitHeaders } from '#/testing/visit'

vi.mock('@tanstack/react-start/server', () => ({ getRequestHeaders: () => visitHeaders.current }))
// The router imports every route, and the webhook's reads the server's environment, which tests don't set.
vi.mock('#/env', () => ({ env: {} }))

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
