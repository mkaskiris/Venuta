import { fail, type Result } from '@venuta/db'
import type { PaymentCountry } from './payment-country.ts'

/** Why a Payments call failed in a way the person can act on. Anything else is thrown. */
export type PaymentsFailure =
  | 'PAYMENTS_NOT_CONFIGURED'
  /** The provider has no such account for this platform, e.g. it was closed. */
  | 'PAYMENT_ACCOUNT_UNREACHABLE'

/**
 * What the provider says of a connected account: Stripe still needs details from
 * its owner; Stripe has them but card payments aren't active; or it can take payments.
 */
export type PaymentAccountState = 'onboarding_incomplete' | 'restricted' | 'can_take_payments'

export interface PaymentAccount {
  state: PaymentAccountState
  /** Three-letter ISO code, lowercase, e.g. `eur`; null until the provider sets one. */
  defaultCurrency: string | null
  displayName: string | null
}

/**
 * An Org's account with the payment provider (Stripe), read live: nothing it
 * returns is stored apart from the account id. The provider is an adapter;
 * tests use `InMemoryPayments` from `@venuta/core/testing`.
 */
export interface Payments {
  /** Creates an account the Org sells through, in `country`, owned by the Org and onboarded by Stripe. */
  createAccount(
    org: { id: string; name: string },
    country: PaymentCountry,
  ): Promise<Result<{ accountId: string }, PaymentsFailure>>
  /** A single-use link to the provider's onboarding; it sends the owner back to `returnUrl`. */
  createOnboardingLink(
    accountId: string,
    urls: { returnUrl: string; refreshUrl: string },
  ): Promise<Result<{ url: string }, PaymentsFailure>>
  readAccount(accountId: string): Promise<Result<PaymentAccount, PaymentsFailure>>
}

/** For an environment without a provider: every call fails with PAYMENTS_NOT_CONFIGURED. */
export const notConfiguredPayments: Payments = {
  createAccount: async () => fail('PAYMENTS_NOT_CONFIGURED'),
  createOnboardingLink: async () => fail('PAYMENTS_NOT_CONFIGURED'),
  readAccount: async () => fail('PAYMENTS_NOT_CONFIGURED'),
}
