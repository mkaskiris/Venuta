import { type BusinessErrorCode, fail, type Result } from '@venuta/db'
import type { PaymentCountry } from './payment-country.ts'

/** Why a Payments call failed in a way the person can act on. Anything else is thrown. */
export type PaymentsFailure = Extract<
  BusinessErrorCode,
  'PAYMENTS_NOT_CONFIGURED' | 'PAYMENT_ACCOUNT_UNREACHABLE'
>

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
  /**
   * A hosted checkout for one Order, charged directly on the Org's account
   * `accountId`, that expires at `expiresAt`. Returns the Buyer to `successUrl` after paying or `cancelUrl` on leaving.
   */
  createCheckout(checkout: CheckoutRequest): Promise<Result<Checkout, PaymentsFailure>>
  /**
   * Expires the open checkout `checkoutId` on the Org's account `accountId`, so
   * it can no longer be paid. `paid` when the buyer paid it first; one already
   * expired stays expired.
   */
  expireCheckout(
    accountId: string,
    checkoutId: string,
  ): Promise<Result<{ paid: boolean }, PaymentsFailure>>
  /** The provider's hosted page for the invoice `invoiceId` on the Org's account `accountId`. The link can expire, so never store it. */
  readInvoiceUrl(
    accountId: string,
    invoiceId: string,
  ): Promise<Result<{ url: string }, PaymentsFailure>>
  /** The refund `refundId` on the Org's account `accountId`, read live. */
  readRefund(accountId: string, refundId: string): Promise<Result<Refund, PaymentsFailure>>
  /**
   * The page in the provider's dashboard where the Org refunds the payment
   * `paymentId` on its account `accountId`; null without a provider. Calls nothing.
   */
  paymentUrl(accountId: string, paymentId: string): string | null
  /**
   * The page in the provider's dashboard for the invoice `invoiceId` on the
   * Org's account `accountId`, where credit notes are made; null without a provider. Calls nothing.
   */
  invoiceUrl(accountId: string, invoiceId: string): string | null
}

export interface CheckoutRequest {
  accountId: string
  /** Venuta's Order, so the Org can find it from its Stripe Dashboard. */
  orderId: string
  /** One line per paid Registration, quantity 1. The price includes VAT at `vatRateBp` basis points. */
  items: { name: string; priceCents: number; vatRateBp: number }[]
  /** An ISO 4217 code. */
  currency: string
  expiresAt: Date
  buyerEmail: string
  successUrl: string
  cancelUrl: string
  /** Markdown shown above the pay button saying paying accepts the Org's terms; null when it has none. */
  termsAgreement: string | null
  /** Issues an invoice once paid: requires the buyer's company name and billing address, and asks for their VAT ID. */
  needsInvoice: boolean
}

/** A checkout the buyer pays on the provider's page at `url`. */
export interface Checkout {
  checkoutId: string
  url: string
}

/** The provider says a checkout on the Org's account `accountId` was paid. */
export interface CheckoutCompleted {
  accountId: string
  checkoutId: string
  paymentId: string
  invoiceId: string | null
}

/** The provider says a checkout on the Org's account `accountId` expired unpaid. */
export interface CheckoutExpired {
  accountId: string
  checkoutId: string
}

/** The provider says something changed about a refund on the Org's account `accountId`. */
export interface RefundChanged {
  accountId: string
  refundId: string
}

/** A refund the organizer made in the provider's dashboard, as the provider reports it. */
export interface Refund {
  refundId: string
  /** The provider's payment it returns money on; null for a charge made outside Checkout. */
  paymentId: string | null
  amountCents: number
  status: 'pending' | 'succeeded' | 'failed'
  createdAt: Date
}

/** For an environment without a provider: every call fails with PAYMENTS_NOT_CONFIGURED. */
export const notConfiguredPayments: Payments = {
  createAccount: async () => fail('PAYMENTS_NOT_CONFIGURED'),
  createOnboardingLink: async () => fail('PAYMENTS_NOT_CONFIGURED'),
  readAccount: async () => fail('PAYMENTS_NOT_CONFIGURED'),
  createCheckout: async () => fail('PAYMENTS_NOT_CONFIGURED'),
  // No checkout can have been created without a provider.
  expireCheckout: async () => {
    throw new Error('Payments are not configured')
  },
  readInvoiceUrl: async () => fail('PAYMENTS_NOT_CONFIGURED'),
  readRefund: async () => fail('PAYMENTS_NOT_CONFIGURED'),
  paymentUrl: () => null,
  invoiceUrl: () => null,
}
