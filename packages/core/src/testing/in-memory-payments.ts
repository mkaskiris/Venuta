import { fail, ok } from '@venuta/db'
import type { PaymentCountry } from '../payments/payment-country.ts'
import type {
  Checkout,
  CheckoutRequest,
  PaymentAccount,
  Payments,
  Refund,
} from '../payments/payments.ts'

// Random, as test files share a database and Stripe never hands out an id twice.
const newId = (prefix: 'acct' | 'cs' | 'in' | 're') => `${prefix}_test_${crypto.randomUUID()}`

/** Test adapter: keeps accounts in memory; tests set the state Stripe would report. */
export class InMemoryPayments implements Payments {
  readonly accounts = new Map<string, PaymentAccount & { orgId: string; country: PaymentCountry }>()
  readonly links: { accountId: string; returnUrl: string; refreshUrl: string }[] = []
  /** The checkouts created, oldest first. */
  readonly checkouts: (CheckoutRequest & Checkout & { status: 'open' | 'paid' | 'expired' })[] = []
  readonly #invoices = new Map<string, { accountId: string; url: string }>()
  readonly #refunds = new Map<string, Refund & { accountId: string }>()
  #whileCreating: (() => Promise<unknown>) | undefined
  #checkoutFails = false

  async createAccount(org: { id: string; name: string }, country: PaymentCountry) {
    const meanwhile = this.#whileCreating
    this.#whileCreating = undefined
    await meanwhile?.()
    const accountId = newId('acct')
    this.accounts.set(accountId, {
      orgId: org.id,
      country,
      state: 'onboarding_incomplete',
      defaultCurrency: null,
      displayName: org.name,
    })
    return ok({ accountId })
  }

  async createOnboardingLink(accountId: string, urls: { returnUrl: string; refreshUrl: string }) {
    if (!this.accounts.has(accountId)) return fail('PAYMENT_ACCOUNT_UNREACHABLE')
    this.links.push({ accountId, ...urls })
    return ok({ url: `https://connect.stripe.test/setup/${accountId}/${this.links.length}` })
  }

  async readAccount(accountId: string) {
    const account = this.accounts.get(accountId)
    if (!account) return fail('PAYMENT_ACCOUNT_UNREACHABLE')
    const { orgId: _, country: __, ...status } = account
    return ok(status)
  }

  async createCheckout(checkout: CheckoutRequest) {
    if (this.#checkoutFails) throw new Error('Stripe refused the Checkout Session')
    if (!this.accounts.has(checkout.accountId)) return fail('PAYMENT_ACCOUNT_UNREACHABLE')
    const meanwhile = this.#whileCreating
    this.#whileCreating = undefined
    await meanwhile?.()
    const checkoutId = newId('cs')
    const url = `https://checkout.stripe.test/c/pay/${checkoutId}`
    this.checkouts.push({ ...checkout, checkoutId, url, status: 'open' })
    return ok({ checkoutId, url })
  }

  async expireCheckout(accountId: string, checkoutId: string) {
    if (!this.accounts.has(accountId)) return fail('PAYMENT_ACCOUNT_UNREACHABLE')
    const checkout = this.#checkout(accountId, checkoutId)
    if (checkout.status === 'open') checkout.status = 'expired'
    return ok({ paid: checkout.status === 'paid' })
  }

  async readInvoiceUrl(accountId: string, invoiceId: string) {
    const invoice = this.#invoices.get(invoiceId)
    if (!this.accounts.has(accountId) || invoice?.accountId !== accountId) {
      return fail('PAYMENT_ACCOUNT_UNREACHABLE')
    }
    return ok({ url: invoice.url })
  }

  async readRefund(accountId: string, refundId: string) {
    const found = this.#refunds.get(refundId)
    if (!this.accounts.has(accountId) || found?.accountId !== accountId) {
      return fail('PAYMENT_ACCOUNT_UNREACHABLE')
    }
    const { accountId: _, ...refund } = found
    return ok(refund)
  }

  paymentUrl(accountId: string, paymentId: string) {
    return `https://dashboard.stripe.test/${accountId}/payments/${paymentId}`
  }

  invoiceUrl(accountId: string, invoiceId: string) {
    return `https://dashboard.stripe.test/${accountId}/invoices/${invoiceId}`
  }

  /**
   * Marks the open checkout paid, as the buyer paying it on Stripe's page would.
   * Returns the id of its invoice, null when the buyer didn't ask for one.
   */
  pay(accountId: string, checkoutId: string): string | null {
    const checkout = this.#checkout(accountId, checkoutId)
    if (checkout.status !== 'open') throw new Error(`Checkout ${checkoutId} is ${checkout.status}`)
    checkout.status = 'paid'
    if (!checkout.needsInvoice) return null
    const invoiceId = newId('in')
    this.#invoices.set(invoiceId, { accountId, url: `https://invoice.stripe.test/i/${invoiceId}` })
    return invoiceId
  }

  #checkout(accountId: string, checkoutId: string) {
    const found = this.checkouts.find(
      (checkout) => checkout.accountId === accountId && checkout.checkoutId === checkoutId,
    )
    if (!found) throw new Error(`No Checkout ${checkoutId} on ${accountId}`)
    return found
  }

  /**
   * Refunds `amountCents` of the payment `paymentId`, as the organizer would in
   * Stripe's dashboard, and returns the refund's id. It starts `pending`.
   */
  refund(accountId: string, paymentId: string, amountCents: number): string {
    const refundId = newId('re')
    this.#refunds.set(refundId, {
      accountId,
      refundId,
      paymentId,
      amountCents,
      status: 'pending',
      createdAt: new Date(),
    })
    return refundId
  }

  /** Sets what Stripe reports for the refund, e.g. once it succeeded. */
  updateRefund(refundId: string, refund: Partial<Pick<Refund, 'status' | 'amountCents'>>): void {
    const found = this.#refunds.get(refundId)
    if (!found) throw new Error(`No refund ${refundId}`)
    Object.assign(found, refund)
  }

  /** Makes every later `createCheckout` throw, as Stripe refusing the session would. */
  failCheckouts(): void {
    this.#checkoutFails = true
  }

  /** Sets what Stripe reports for the account, e.g. once its owner finished onboarding. */
  update(accountId: string, status: Partial<PaymentAccount>): void {
    const account = this.accounts.get(accountId)
    if (!account) throw new Error(`No account ${accountId}`)
    Object.assign(account, status)
  }

  /** Runs `meanwhile` inside the next `createAccount` or `createCheckout` call, before it answers, for races. */
  whileCreating(meanwhile: () => Promise<unknown>): void {
    this.#whileCreating = meanwhile
  }
}
