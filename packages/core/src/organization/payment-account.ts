import { type Db, fail, ok, type Result } from '@venuta/db'
import * as orgs from '@venuta/db/organization/organization.repository'
import type { PaymentCountry } from '../payments/payment-country.ts'
import type { PaymentAccount, Payments, PaymentsFailure } from '../payments/payments.ts'

/**
 * What the Org's Members see of its Stripe account. Never the account id: it
 * stays on the server.
 */
export type PaymentAccountStatus =
  | {
      state: 'not_connected'
      /** The account disconnected last, which the owner may reconnect. */
      previousAccount: { displayName: string | null } | null
    }
  | PaymentAccount
  /** Connected, but Stripe no longer has the account (e.g. closed); the owner disconnects it. */
  | { state: 'unreachable' }

/** Where Stripe's onboarding sends the owner back to. */
export type OnboardingUrls = { returnUrl: string; refreshUrl: string }

type Connected = Result<{ onboardingUrl: string | null }, PaymentsFailure>

/** The Org's Stripe account as Stripe reports it now; nothing of it is stored. */
export async function paymentAccountStatus(
  db: Db,
  payments: Payments,
  orgId: string,
): Promise<Result<PaymentAccountStatus, PaymentsFailure>> {
  const { accountId, connected } = await orgs.findPaymentAccount(db, orgId)
  if (!accountId) return ok({ state: 'not_connected', previousAccount: null })
  const read = await payments.readAccount(accountId)
  if (!read.ok && read.reason !== 'PAYMENT_ACCOUNT_UNREACHABLE') return read
  const account = read.ok ? read.value : null
  if (connected) return ok(account ?? { state: 'unreachable' })
  // A previous account Stripe no longer has can still be replaced by a new one.
  return ok({
    state: 'not_connected',
    previousAccount: { displayName: account?.displayName ?? null },
  })
}

/**
 * Connects the Org's Stripe account: its previous one if it has one, else a
 * new one in `country`, which only a new one needs. Returns an onboarding link
 * while Stripe still needs details, which is also how the owner resumes
 * unfinished onboarding.
 */
export async function connectPaymentAccount(
  db: Db,
  payments: Payments,
  org: { id: string; name: string },
  country: PaymentCountry | undefined,
  urls: OnboardingUrls,
): Promise<Result<{ onboardingUrl: string | null }, PaymentsFailure | 'PAYMENT_COUNTRY_REQUIRED'>> {
  const { accountId } = await orgs.findPaymentAccount(db, org.id)
  if (accountId) {
    await orgs.markPaymentAccountConnected(db, org.id)
    return onboardingLinkIfIncomplete(payments, accountId, urls)
  }
  if (!country) return fail('PAYMENT_COUNTRY_REQUIRED')
  const created = await payments.createAccount(org, country)
  if (!created.ok) return created
  const stored = await orgs.storePaymentAccount(db, org.id, null, created.value.accountId)
  if (stored.accountId === created.value.accountId) {
    return onboardingLink(payments, stored.accountId, urls)
  }
  // A Connect that ran at the same time stored its account first; use that one.
  if (!stored.accountId) throw new Error(`Org ${org.id} has no Stripe account after storing one`)
  return onboardingLinkIfIncomplete(payments, stored.accountId, urls)
}

/**
 * Replaces the Org's previous Stripe account with a new one and connects it.
 * Refused while an account is connected: that one is disconnected first.
 */
export async function connectNewPaymentAccount(
  db: Db,
  payments: Payments,
  org: { id: string; name: string },
  country: PaymentCountry,
  urls: OnboardingUrls,
): Promise<
  Result<{ onboardingUrl: string | null }, PaymentsFailure | 'PAYMENT_ACCOUNT_CONNECTED'>
> {
  const current = await orgs.findPaymentAccount(db, org.id)
  if (current.connected) return fail('PAYMENT_ACCOUNT_CONNECTED')
  const created = await payments.createAccount(org, country)
  if (!created.ok) return created
  const stored = await orgs.storePaymentAccount(
    db,
    org.id,
    current.accountId,
    created.value.accountId,
  )
  if (stored.accountId !== created.value.accountId) return fail('PAYMENT_ACCOUNT_CONNECTED')
  return onboardingLink(payments, stored.accountId, urls)
}

/**
 * Disconnects the Org's Stripe account. Stripe isn't told: the account stays as it is.
 * Callers go through event's `disconnectPayments`, which checks `canDisconnectPayments` first.
 */
export function disconnectPaymentAccount(db: Db, orgId: string) {
  return orgs.markPaymentAccountDisconnected(db, orgId)
}

async function onboardingLinkIfIncomplete(
  payments: Payments,
  accountId: string,
  urls: OnboardingUrls,
): Promise<Connected> {
  const account = await payments.readAccount(accountId)
  if (!account.ok) return account
  if (account.value.state !== 'onboarding_incomplete') return ok({ onboardingUrl: null })
  return onboardingLink(payments, accountId, urls)
}

/** A new account always needs onboarding. */
async function onboardingLink(
  payments: Payments,
  accountId: string,
  urls: OnboardingUrls,
): Promise<Connected> {
  const link = await payments.createOnboardingLink(accountId, urls)
  if (!link.ok) return link
  return ok({ onboardingUrl: link.value.url })
}
