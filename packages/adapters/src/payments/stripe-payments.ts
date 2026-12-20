import type {
  CheckoutRequest,
  PaymentAccount,
  PaymentAccountState,
  PaymentCountry,
  Payments,
  PaymentsFailure,
  Refund,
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
  readonly #live: boolean

  constructor(secretKey: string) {
    this.#stripe = new Stripe(secretKey)
    this.#live = /^[a-z]+_live_/.test(secretKey)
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

  /**
   * A hosted Checkout Session charged directly on the Org's account, with no
   * platform fee, in the Event's currency: cards only (Apple Pay and Google
   * Pay are cards), no Link.
   */
  async createCheckout(checkout: CheckoutRequest): ReturnType<Payments['createCheckout']> {
    const onAccount = { stripeAccount: checkout.accountId }
    try {
      const rates = new Map<number, string>()
      const lineItems = []
      for (const item of checkout.items) {
        const taxRate =
          rates.get(item.vatRateBp) ?? (await this.#vatRate(item.vatRateBp, onAccount))
        rates.set(item.vatRateBp, taxRate)
        lineItems.push({
          quantity: 1,
          price_data: {
            currency: checkout.currency.toLowerCase(),
            unit_amount: item.priceCents,
            product_data: { name: item.name },
          },
          tax_rates: [taxRate],
        })
      }
      const session = await this.#stripe.checkout.sessions.create(
        {
          mode: 'payment',
          line_items: lineItems,
          allowed_payment_method_types: ['card'],
          wallet_options: { link: { display: 'never' } },
          // Charged in the Event's currency, so Stripe's VAT matches the Registration's.
          adaptive_pricing: { enabled: false },
          expires_at: Math.floor(checkout.expiresAt.getTime() / 1000),
          customer_email: checkout.buyerEmail,
          // Not `consent_collection`: it links the terms in the account's Stripe settings, not the Org's.
          ...(checkout.termsAgreement && {
            custom_text: { submit: { message: checkout.termsAgreement } },
          }),
          ...(checkout.needsInvoice && {
            invoice_creation: { enabled: true },
            name_collection: { business: { enabled: true, optional: false } },
            billing_address_collection: 'required',
            // Optional: some companies and associations aren't VAT-registered.
            tax_id_collection: { enabled: true, required: 'never' },
          }),
          client_reference_id: checkout.orderId,
          metadata: { order_id: checkout.orderId },
          success_url: checkout.successUrl,
          cancel_url: checkout.cancelUrl,
        },
        onAccount,
      )
      if (!session.url) throw new Error(`Checkout Session ${session.id} has no URL`)
      return { ok: true, value: { checkoutId: session.id, url: session.url } }
    } catch (error) {
      if (isUnreachable(error)) return unreachable
      throw error
    }
  }

  // Stripe expires only an open session and refuses any other with a 400, so a refusal reads its status.
  async expireCheckout(
    accountId: string,
    checkoutId: string,
  ): ReturnType<Payments['expireCheckout']> {
    const onAccount = { stripeAccount: accountId }
    try {
      await this.#stripe.checkout.sessions.expire(checkoutId, {}, onAccount)
      return { ok: true, value: { paid: false } }
    } catch (error) {
      if (isUnreachable(error)) return unreachable
      if (!(error instanceof Stripe.errors.StripeInvalidRequestError)) throw error
      const session = await this.#stripe.checkout.sessions.retrieve(checkoutId, {}, onAccount)
      if (session.status === 'complete') return { ok: true, value: { paid: true } }
      if (session.status === 'expired') return { ok: true, value: { paid: false } }
      throw error
    }
  }

  async readInvoiceUrl(
    accountId: string,
    invoiceId: string,
  ): ReturnType<Payments['readInvoiceUrl']> {
    try {
      const invoice = await this.#stripe.invoices.retrieve(
        invoiceId,
        {},
        { stripeAccount: accountId },
      )
      // The hosted page shows the invoice as paid; the PDF, made before the payment, says "due".
      if (!invoice.hosted_invoice_url) throw new Error(`Invoice ${invoiceId} has no hosted page`)
      return { ok: true, value: { url: invoice.hosted_invoice_url } }
    } catch (error) {
      if (isUnreachable(error)) return unreachable
      throw error
    }
  }

  async readRefund(accountId: string, refundId: string): ReturnType<Payments['readRefund']> {
    try {
      const refund = await this.#stripe.refunds.retrieve(refundId, {}, { stripeAccount: accountId })
      return { ok: true, value: refundOf(refund) }
    } catch (error) {
      if (isUnreachable(error)) return unreachable
      throw error
    }
  }

  // Naming the account opens it even when the organizer's Stripe login is on another one.
  // https://docs.stripe.com/stripe-apps/deep-links documents the account and mode segments.
  paymentUrl(accountId: string, paymentId: string): string {
    const mode = this.#live ? '' : '/test'
    return `https://dashboard.stripe.com/${accountId}${mode}/payments/${paymentId}`
  }

  invoiceUrl(accountId: string, invoiceId: string): string {
    const mode = this.#live ? '' : '/test'
    return `https://dashboard.stripe.com/${accountId}${mode}/invoices/${invoiceId}`
  }

  /**
   * The account's inclusive manual Tax Rate "VAT" at `vatRateBp`, created on
   * first use (docs/adr/0006-orgs-sell-their-own-tickets.md).
   */
  async #vatRate(vatRateBp: number, onAccount: Stripe.RequestOptions): Promise<string> {
    const percentage = vatRateBp / 100
    const rates = this.#stripe.taxRates.list(
      { active: true, inclusive: true, limit: 100 },
      onAccount,
    )
    for await (const rate of rates) {
      if (rate.display_name === 'VAT' && rate.percentage === percentage) return rate.id
    }
    const created = await this.#stripe.taxRates.create(
      { display_name: 'VAT', percentage, inclusive: true },
      onAccount,
    )
    return created.id
  }
}

/** Stripe answers 404 for an unknown account and 403 for one that isn't this platform's. */
function isUnreachable(error: unknown) {
  return (
    error instanceof Stripe.errors.StripeError &&
    (error.statusCode === 403 || error.statusCode === 404)
  )
}

/**
 * What Venuta records of a refund. One that needs the buyer's action is still
 * pending; a canceled one returned nothing, as a failed one.
 */
export function refundOf(refund: Stripe.Refund): Refund {
  const paymentIntent = refund.payment_intent
  return {
    refundId: refund.id,
    paymentId: typeof paymentIntent === 'string' ? paymentIntent : (paymentIntent?.id ?? null),
    amountCents: refund.amount,
    status:
      refund.status === 'succeeded'
        ? 'succeeded'
        : refund.status === 'failed' || refund.status === 'canceled'
          ? 'failed'
          : 'pending',
    createdAt: new Date(refund.created * 1000),
  }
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
