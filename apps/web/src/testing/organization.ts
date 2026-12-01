import { call } from '@orpc/server'
import type { PaymentAccount } from '@venuta/core'
import type { InMemoryPayments } from '@venuta/core/testing'
import { paymentAccount } from '#/modules/organization/payment-account.router'
import type { ORPCContext } from '#/orpc/procedures'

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
