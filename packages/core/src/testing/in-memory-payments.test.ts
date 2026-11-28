import { describe, expect, it } from 'vitest'
import { InMemoryPayments } from './in-memory-payments.ts'

const urls = { returnUrl: 'http://localhost:3000/back', refreshUrl: 'http://localhost:3000/again' }

describe('InMemoryPayments', () => {
  it('creates accounts that need onboarding, and records their links', async () => {
    const payments = new InMemoryPayments()

    const created = await payments.createAccount({ id: 'org-1', name: 'Acme' }, 'NL')
    if (!created.ok) throw new Error('not created')
    const link = await payments.createOnboardingLink(created.value.accountId, urls)

    expect(await payments.readAccount(created.value.accountId)).toEqual({
      ok: true,
      value: { state: 'onboarding_incomplete', defaultCurrency: null, displayName: 'Acme' },
    })
    expect(link).toEqual({ ok: true, value: { url: expect.any(String) } })
    expect(payments.links).toEqual([{ accountId: created.value.accountId, ...urls }])
  })

  it('reports the state it was told Stripe has', async () => {
    const payments = new InMemoryPayments()
    const created = await payments.createAccount({ id: 'org-1', name: 'Acme' }, 'NL')
    if (!created.ok) throw new Error('not created')

    payments.update(created.value.accountId, { state: 'can_take_payments', defaultCurrency: 'eur' })

    expect(await payments.readAccount(created.value.accountId)).toMatchObject({
      value: { state: 'can_take_payments', defaultCurrency: 'eur' },
    })
  })

  it('answers PAYMENT_ACCOUNT_UNREACHABLE for an account it has not got', async () => {
    const payments = new InMemoryPayments()

    expect(await payments.readAccount('acct_unknown')).toEqual({
      ok: false,
      reason: 'PAYMENT_ACCOUNT_UNREACHABLE',
    })
    expect(await payments.createOnboardingLink('acct_unknown', urls)).toEqual({
      ok: false,
      reason: 'PAYMENT_ACCOUNT_UNREACHABLE',
    })
  })

  it('runs what it was given inside the next account creation, once', async () => {
    const payments = new InMemoryPayments()
    const order: string[] = []
    payments.whileCreating(async () => {
      order.push('meanwhile')
      await payments.createAccount({ id: 'org-2', name: 'Other' }, 'NL')
    })

    await payments.createAccount({ id: 'org-1', name: 'Acme' }, 'NL')

    expect(order).toEqual(['meanwhile'])
    expect([...payments.accounts.values()].map((account) => account.orgId)).toEqual([
      'org-2',
      'org-1',
    ])
  })
})
