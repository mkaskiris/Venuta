import type {
  PaymentAccount,
  PaymentAccountState,
  PaymentCountry,
  Payments,
  PaymentsFailure,
} from '@venuta/core'
import Stripe from 'stripe'

type Failure = { ok: false; reason: PaymentsFailure }
const unreachable: Failure = { ok: false, reason: 'PAYMENT_ACCOUNT_UNREACHABLE' }

/**
 * Stripe Connect through Accounts v2: each Org's account has the full Stripe
 * Dashboard, Stripe collects its fees and losses, and it sells as the merchant
 * (direct charges, docs/adr/0006-orgs-sell-their-own-tickets.md).
 */
export class StripePayments implements Payments {
  readonly #stripe: Stripe

  constructor(secretKey: string) {
    this.#stripe = new Stripe(secretKey)
  }

  // Stripe adds the merchant configuration only to an account whose country it knows.
  async createAccount(
    org: { id: string; name: string },
    country: PaymentCountry,
  ): ReturnType<Payments['createAccount']> {
    const account = await this.#stripe.v2.core.accounts.create({
      display_name: org.name,
      identity: { country },
      dashboard: 'full',
      defaults: { responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' } },
      configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
      metadata: { org_id: org.id },
    })
    return { ok: true, value: { accountId: account.id } }
  }

  async createOnboardingLink(
    accountId: string,
    urls: { returnUrl: string; refreshUrl: string },
  ): ReturnType<Payments['createOnboardingLink']> {
    try {
      const link = await this.#stripe.v2.core.accountLinks.create({
        account: accountId,
        use_case: {
          type: 'account_onboarding',
          account_onboarding: { return_url: urls.returnUrl, refresh_url: urls.refreshUrl },
        },
      })
      return { ok: true, value: { url: link.url } }
    } catch (error) {
      if (isUnreachable(error)) return unreachable
      throw error
    }
  }

  async readAccount(accountId: string): ReturnType<Payments['readAccount']> {
    try {
      const account = await this.#stripe.v2.core.accounts.retrieve(accountId, {
        include: ['configuration.merchant', 'defaults', 'requirements'],
      })
      if (account.closed) return unreachable
      return { ok: true, value: paymentAccountOf(account) }
    } catch (error) {
      if (isUnreachable(error)) return unreachable
      throw error
    }
  }
}

/** Stripe answers 404 for an unknown account and 403 for one that isn't this platform's. */
function isUnreachable(error: unknown) {
  return (
    error instanceof Stripe.errors.StripeError &&
    (error.statusCode === 403 || error.statusCode === 404)
  )
}

/** What Venuta shows of a v2 account read with its merchant configuration and requirements. */
export function paymentAccountOf(account: Stripe.V2.Core.Account): PaymentAccount {
  return {
    state: stateOf(account),
    defaultCurrency: account.defaults?.currency ?? null,
    displayName: account.display_name ?? null,
  }
}

function stateOf(account: Stripe.V2.Core.Account): PaymentAccountState {
  if (account.configuration?.merchant?.capabilities?.card_payments?.status === 'active') {
    return 'can_take_payments'
  }
  const ownerMustAct = account.requirements?.entries?.some(
    (entry) =>
      entry.awaiting_action_from === 'user' && entry.minimum_deadline.status !== 'eventually_due',
  )
  return ownerMustAct ? 'onboarding_incomplete' : 'restricted'
}
