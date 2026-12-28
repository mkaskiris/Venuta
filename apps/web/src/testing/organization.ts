import { call } from '@orpc/server'
import type { PaymentAccount } from '@venuta/core'
import type { InMemoryPayments } from '@venuta/core/testing'
import { paymentAccount } from '#/modules/organization/payment-account.router'
import type { ORPCContext } from '#/orpc/procedures'
import { authPost, emailOf } from './auth'

/**
 * Connects a new Stripe account for the Org as its owner, and has Stripe
 * report it as `account` says: by default, taking payments in EUR.
 */
export async function connectStripe(
  org: { owner: ORPCContext; slug: string; orgId: string; payments: InMemoryPayments },
  account: Partial<PaymentAccount> = {},
) {
  await call(paymentAccount.connect, { orgSlug: org.slug, country: 'NL' }, { context: org.owner })
  const accountId = [...org.payments.accounts].find(([, stored]) => stored.orgId === org.orgId)?.[0]
  if (!accountId) throw new Error('No account connected')
  org.payments.update(accountId, { state: 'can_take_payments', defaultCurrency: 'eur', ...account })
  return accountId
}

/** Sets the Org's terms URL, or removes it, as its owner, through Better Auth's endpoint. */
export async function setTermsUrl(
  org: { owner: ORPCContext; orgId: string },
  termsUrl: string | null,
) {
  const response = await authPost(
    org.owner.getAuth(),
    '/organization/update',
    { organizationId: org.orgId, data: { termsUrl } },
    undefined,
    org.owner.headers,
  )
  if (!response.ok) throw new Error(`Terms URL not set: ${response.status}`)
}

/** Makes the context's Person a Member of the Org with `role`, invited by its owner. */
export async function join(
  context: ORPCContext,
  org: { owner: ORPCContext; orgId: string },
  role: 'admin' | 'staff',
) {
  const { id: invitationId } = await invite(org.owner, org.orgId, await emailOf(context), role)
  await context.getAuth().api.acceptInvitation({ body: { invitationId }, headers: context.headers })
}

/** Invites `email` to the Org as the context's Person, through Better Auth's endpoint. */
export function invite(
  context: ORPCContext,
  organizationId: string,
  email: string,
  role: string | string[] = 'staff',
) {
  return context.getAuth().api.createInvitation({
    // The plugin's types only know its default roles (admin, member, owner).
    body: { email, role: role as 'admin', organizationId },
    headers: context.headers,
  })
}
