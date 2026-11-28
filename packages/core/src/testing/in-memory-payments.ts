import { fail, ok } from '@venuta/db'
import type { PaymentCountry } from '../payments/payment-country.ts'
import type { PaymentAccount, Payments } from '../payments/payments.ts'

// Module-wide, so two fakes never hand out the same account id, as Stripe wouldn't.
let created = 0

/** Test adapter: keeps accounts in memory; tests set the state Stripe would report. */
export class InMemoryPayments implements Payments {
  readonly accounts = new Map<string, PaymentAccount & { orgId: string; country: PaymentCountry }>()
  readonly links: { accountId: string; returnUrl: string; refreshUrl: string }[] = []
  #whileCreating: (() => Promise<unknown>) | undefined

  async createAccount(org: { id: string; name: string }, country: PaymentCountry) {
    const meanwhile = this.#whileCreating
    this.#whileCreating = undefined
    await meanwhile?.()
    const accountId = `acct_test_${++created}`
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

  /** Sets what Stripe reports for the account, e.g. once its owner finished onboarding. */
  update(accountId: string, status: Partial<PaymentAccount>): void {
    const account = this.accounts.get(accountId)
    if (!account) throw new Error(`No account ${accountId}`)
    Object.assign(account, status)
  }

  /** Runs `meanwhile` inside the next `createAccount` call, before it answers, for races. */
  whileCreating(meanwhile: () => Promise<unknown>): void {
    this.#whileCreating = meanwhile
  }
}
