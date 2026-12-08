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
      /**
       * The account disconnected last, which the owner may reconnect; `unreachable`
       * once Stripe no longer has it, so only a new account can replace it.
       */
      previousAccount: { displayName: string | null } | 'unreachable' | null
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
  return ok({
    state: 'not_connected',
    previousAccount: account ? { displayName: account.displayName } : 'unreachable',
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
    // Checked first, so an account Stripe no longer has is never connected again.
    const account = await payments.readAccount(accountId)
    if (!account.ok) return account
    const stored = await orgs.markPaymentAccountConnected(db, org.id, accountId)
    if (stored.accountId === accountId) {
      return onboardingLinkIfIncomplete(payments, account.value, accountId, urls)
    }
    // A new account replaced this one meanwhile; use that one.
    return useStoredAccount(payments, org.id, stored.accountId, urls)
  }
  if (!country) return fail('PAYMENT_COUNTRY_REQUIRED')
  const created = await payments.createAccount(org, country)
  if (!created.ok) return created
  const stored = await orgs.storePaymentAccount(db, org.id, null, created.value.accountId)
  if (stored.accountId === created.value.accountId) {
    return onboardingLink(payments, stored.accountId, urls)
  }
  // A Connect that ran at the same time stored its account first; use that one.
  return useStoredAccount(payments, org.id, stored.accountId, urls)
}

async function useStoredAccount(
  payments: Payments,
  orgId: string,
  accountId: string | null,
  urls: OnboardingUrls,
) {
  if (!accountId) throw new Error(`Org ${orgId} has no Stripe account after storing one`)
  const account = await payments.readAccount(accountId)
  if (!account.ok) return account
  return onboardingLinkIfIncomplete(payments, account.value, accountId, urls)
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

/** The Org's connected Stripe account, read in `db` or a transaction, or null. */
export async function connectedPaymentAccountId(db: Pick<Db, 'select'>, orgId: string) {
  const { accountId, connected } = await orgs.findPaymentAccount(db, orgId)
  return connected ? accountId : null
}

/**
 * Disconnects the Org's Stripe account. Stripe isn't told: the account stays as it is.
 * Callers go through event's `disconnectPayments`, which checks for paid Ticket Types on sale first.
 */
export function disconnectPaymentAccount(db: Db, orgId: string) {
  return orgs.markPaymentAccountDisconnected(db, orgId)
}

async function onboardingLinkIfIncomplete(
  payments: Payments,
  account: PaymentAccount,
  accountId: string,
  urls: OnboardingUrls,
): Promise<Connected> {
  if (account.state !== 'onboarding_incomplete') return ok({ onboardingUrl: null })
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
