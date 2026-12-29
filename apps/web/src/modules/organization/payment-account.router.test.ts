import { call } from '@orpc/server'
import { notConfiguredPayments } from '@venuta/core'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { event } from '#/modules/event/event.router'
import type { ORPCContext } from '#/orpc/procedures'
import { contextOf, onOwnConnection, ownedOrg, refusals, testBaseUrl } from '#/testing/auth'
import {
  alwaysOnSale,
  cancelEvent,
  moveEvent,
  orgWithPublishedEvent,
  past,
  versionOf,
} from '#/testing/event'
import { connectStripe } from '#/testing/organization'
import { paymentAccount } from './payment-account.router'

type Org = Awaited<ReturnType<typeof ownedOrg>>

function status(context: ORPCContext, org: Org) {
  return call(paymentAccount.status, { orgSlug: org.slug }, { context })
}

/** Connects with `country`, which only a new account needs. */
function connect(context: ORPCContext, org: Org, country?: 'NL' | 'DE') {
  return call(paymentAccount.connect, { orgSlug: org.slug, country }, { context })
}

function connectNew(context: ORPCContext, org: Org, country: 'NL' | 'DE' = 'DE') {
  return call(paymentAccount.connectNew, { orgSlug: org.slug, country }, { context })
}

function disconnect(context: ORPCContext, org: Org) {
  return call(paymentAccount.disconnect, { orgSlug: org.slug }, { context })
}

async function storedOf(org: Org) {
  const [row] = await org.owner
    .getDb()
    .select({
      provider: schema.organization.paymentProvider,
      accountId: schema.organization.paymentAccountId,
      connectedAt: schema.organization.paymentConnectedAt,
    })
    .from(schema.organization)
    .where(eq(schema.organization.id, org.orgId))
  if (!row) throw new Error('No Org')
  return row
}

async function accountIdOf(org: Org) {
  const { accountId } = await storedOf(org)
  if (!accountId) throw new Error('No account stored')
  return accountId
}

/** An Org whose owner connected a Stripe account that Stripe reports in `state`. */
async function connectedOrg(state: 'onboarding_incomplete' | 'restricted' | 'can_take_payments') {
  const org = await ownedOrg()
  await connect(org.owner, org, 'NL')
  org.payments.update(await accountIdOf(org), { state, defaultCurrency: 'eur' })
  return org
}

const ownerOnly = [
  ['admin', 'FORBIDDEN'],
  ['staff', 'FORBIDDEN'],
  ['non-Member', 'NOT_FOUND'],
  ['signed out', 'UNAUTHORIZED'],
] as const

describe('paymentAccount.status', () => {
  it.each(
    refusals(null),
  )("answers %s with the Org's status, or refuses with %s", async (caller, refusal) => {
    const org = await connectedOrg('can_take_payments')
    const context = await contextOf(caller, org)

    const result = status(context, org)

    if (refusal) await expect(result).rejects.toMatchObject({ code: refusal })
    else
      await expect(result).resolves.toEqual({
        state: 'can_take_payments',
        defaultCurrency: 'eur',
        displayName: 'Acme',
      })
  })

  it('shows not connected for an Org that never connected', async () => {
    const org = await ownedOrg()

    expect(await status(org.owner, org)).toEqual({ state: 'not_connected', previousAccount: null })
  })

  it('shows an account Stripe has restricted', async () => {
    const org = await connectedOrg('restricted')

    expect(await status(org.owner, org)).toMatchObject({ state: 'restricted' })
  })

  it('shows a connected account Stripe no longer has as unreachable, which the owner can disconnect and replace', async () => {
    const org = await connectedOrg('can_take_payments')
    const previous = await accountIdOf(org)
    org.payments.accounts.delete(previous)

    expect(await status(org.owner, org)).toEqual({ state: 'unreachable' })

    await disconnect(org.owner, org)
    await connectNew(org.owner, org)

    expect(await accountIdOf(org)).not.toBe(previous)
    expect(await status(org.owner, org)).toMatchObject({ state: 'onboarding_incomplete' })
  })
})

describe('paymentAccount.connect', () => {
  it('stores a new account, returns its onboarding link, and shows it once Stripe can take payments', async () => {
    const org = await ownedOrg()

    const { onboardingUrl } = await connect(org.owner, org, 'NL')

    const accountId = await accountIdOf(org)
    const settings = `${testBaseUrl}/orgs/${org.slug}/settings`
    expect(await storedOf(org)).toMatchObject({ provider: 'stripe', connectedAt: expect.any(Date) })
    expect(org.payments.accounts.get(accountId)).toMatchObject({ orgId: org.orgId, country: 'NL' })
    expect(onboardingUrl).toEqual(expect.any(String))
    expect(org.payments.links).toEqual([{ accountId, returnUrl: settings, refreshUrl: settings }])
    expect(await status(org.owner, org)).toMatchObject({ state: 'onboarding_incomplete' })

    org.payments.update(accountId, { state: 'can_take_payments', defaultCurrency: 'eur' })

    expect(await status(org.owner, org)).toEqual({
      state: 'can_take_payments',
      defaultCurrency: 'eur',
      displayName: 'Acme',
    })
  })

  it('resumes unfinished onboarding with a fresh link to the same account', async () => {
    const org = await connectedOrg('onboarding_incomplete')
    const accountId = await accountIdOf(org)

    const { onboardingUrl } = await connect(org.owner, org)

    expect(onboardingUrl).toEqual(expect.any(String))
    expect(org.payments.links.map((link) => link.accountId)).toEqual([accountId, accountId])
    expect(await accountIdOf(org)).toBe(accountId)
  })

  it('keeps the account a Connect at the same time stored first', async () => {
    const org = await ownedOrg()
    let winner: { onboardingUrl: string | null } | undefined
    // The second Connect runs to the end while the first waits on Stripe.
    org.payments.whileCreating(async () => {
      winner = await connect(onOwnConnection(org.owner), org, 'NL')
    })

    const loser = await connect(org.owner, org, 'DE')

    const accountId = await accountIdOf(org)
    expect(winner?.onboardingUrl).toEqual(expect.any(String))
    expect(loser.onboardingUrl).toEqual(expect.any(String))
    expect(org.payments.links.map((link) => link.accountId)).toEqual([accountId, accountId])
  })

  it('leaves another Org untouched', async () => {
    const org = await ownedOrg()
    const other = await connectedOrg('can_take_payments')

    await connect(org.owner, org, 'NL')

    expect(await accountIdOf(other)).not.toBe(await accountIdOf(org))
    expect(await status(other.owner, other)).toMatchObject({ state: 'can_take_payments' })
  })

  it("refuses another Org's owner as for an unknown Org, and changes nothing", async () => {
    const org = await connectedOrg('can_take_payments')
    const other = await ownedOrg()
    const stranger = { ...other.owner, payments: org.payments }

    const results = await Promise.allSettled([
      status(stranger, org),
      connect(stranger, org, 'NL'),
      disconnect(stranger, org),
      connectNew(stranger, org),
    ])

    expect(results.map((result) => result.status === 'rejected' && result.reason.code)).toEqual([
      'NOT_FOUND',
      'NOT_FOUND',
      'NOT_FOUND',
      'NOT_FOUND',
    ])
    expect(await storedOf(org)).toMatchObject({ connectedAt: expect.any(Date) })
    expect(await status(org.owner, org)).toMatchObject({ state: 'can_take_payments' })
  })

  it.each(ownerOnly)('refuses %s with %s and stores nothing', async (caller, refusal) => {
    const org = await ownedOrg()
    const context = await contextOf(caller, org)

    await expect(connect(context, org, 'NL')).rejects.toMatchObject({ code: refusal })
    expect(await storedOf(org)).toEqual({ provider: null, accountId: null, connectedAt: null })
  })

  it('answers PAYMENTS_NOT_CONFIGURED without a Stripe key, and stores nothing', async () => {
    const org = await ownedOrg()
    const unconfigured = { ...org.owner, payments: notConfiguredPayments }

    await expect(connect(unconfigured, org, 'NL')).rejects.toMatchObject({
      code: 'PAYMENTS_NOT_CONFIGURED',
    })
    expect(await storedOf(org)).toMatchObject({ accountId: null })
  })

  it('needs a country for a new account, and stores nothing without one', async () => {
    const org = await ownedOrg()

    await expect(connect(org.owner, org)).rejects.toMatchObject({
      code: 'PAYMENT_COUNTRY_REQUIRED',
    })
    expect(await storedOf(org)).toMatchObject({ accountId: null })
  })

  it("refuses a country Stripe accounts can't be in", async () => {
    const org = await ownedOrg()

    await expect(
      call(
        paymentAccount.connect,
        { orgSlug: org.slug, country: 'XX' as 'NL' },
        { context: org.owner },
      ),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    expect(await storedOf(org)).toMatchObject({ accountId: null })
  })

  it("can't be set through Better Auth's Org update", async () => {
    const org = await ownedOrg()
    // Not in the endpoint's types, as a crafted request would send them.
    const data: Record<string, unknown> = {
      name: 'Acme',
      paymentAccountId: 'acct_1',
      paymentConnectedAt: new Date(),
    }

    await org.owner.getAuth().api.updateOrganization({
      body: { organizationId: org.orgId, data },
      headers: org.owner.headers,
    })

    expect(await storedOf(org)).toEqual({ provider: null, accountId: null, connectedAt: null })
  })
})

describe('paymentAccount.disconnect', () => {
  it('keeps the account as the previous one, no longer connected', async () => {
    const org = await connectedOrg('can_take_payments')
    const accountId = await accountIdOf(org)

    await disconnect(org.owner, org)

    expect(await storedOf(org)).toEqual({ provider: 'stripe', accountId, connectedAt: null })
    expect(await status(org.owner, org)).toEqual({
      state: 'not_connected',
      previousAccount: { displayName: 'Acme' },
    })
  })

  it.each(ownerOnly)('refuses %s with %s and stays connected', async (caller, refusal) => {
    const org = await connectedOrg('can_take_payments')
    const context = await contextOf(caller, org)

    await expect(disconnect(context, org)).rejects.toMatchObject({ code: refusal })
    expect(await storedOf(org)).toMatchObject({ connectedAt: expect.any(Date) })
  })

  /** The Org's Event, with a Ticket Type priced above 0, left in `state`. */
  async function sellingPaidTickets(state: 'published' | 'draft' | 'ended' | 'cancelled') {
    const org = await orgWithPublishedEvent({}, { draft: state === 'draft' })
    await connectStripe(org)
    await call(
      event.addTicketType,
      {
        orgSlug: org.slug,
        code: org.code,
        ticketType: {
          name: 'VIP',
          priceCents: 5000,
          vatRateBp: 2100,
          capacity: null,
          ...alwaysOnSale,
        },
      },
      { context: org.owner },
    )
    if (state === 'ended') await moveEvent(org.owner, org.id, past)
    if (state === 'cancelled') await cancelEvent(org.owner, org, await versionOf(org))
    return org
  }

  it('refuses while a Published Event that has not ended sells paid tickets, with PAID_TICKETS_ON_SALE', async () => {
    const org = await sellingPaidTickets('published')

    await expect(disconnect(org.owner, org)).rejects.toMatchObject({
      code: 'PAID_TICKETS_ON_SALE',
      status: 409,
      defined: true,
    })
    expect(await storedOf(org)).toMatchObject({ connectedAt: expect.any(Date) })
  })

  it.each([
    'draft',
    'ended',
    'cancelled',
  ] as const)('disconnects when the Event with paid tickets is %s', async (state) => {
    const org = await sellingPaidTickets(state)

    await disconnect(org.owner, org)

    expect(await storedOf(org)).toMatchObject({ connectedAt: null })
  })

  it("isn't held back by another Org's paid tickets", async () => {
    await sellingPaidTickets('published')
    const org = await connectedOrg('can_take_payments')

    await disconnect(org.owner, org)

    expect(await storedOf(org)).toMatchObject({ connectedAt: null })
  })

  it("won't reconnect a previous account Stripe no longer has, and offers only a new one", async () => {
    const org = await connectedOrg('can_take_payments')
    await disconnect(org.owner, org)
    org.payments.accounts.delete(await accountIdOf(org))

    await expect(connect(org.owner, org)).rejects.toMatchObject({
      code: 'PAYMENT_ACCOUNT_UNREACHABLE',
    })
    expect(await storedOf(org)).toMatchObject({ connectedAt: null })
    expect(await status(org.owner, org)).toEqual({
      state: 'not_connected',
      previousAccount: 'unreachable',
    })
  })
})

describe('reconnecting', () => {
  it('reuses the previous account, with no onboarding once Stripe can take payments', async () => {
    const org = await connectedOrg('can_take_payments')
    const accountId = await accountIdOf(org)
    await disconnect(org.owner, org)

    expect(await connect(org.owner, org)).toEqual({ onboardingUrl: null })
    expect(await storedOf(org)).toEqual({
      provider: 'stripe',
      accountId,
      connectedAt: expect.any(Date),
    })
    expect(await status(org.owner, org)).toMatchObject({ state: 'can_take_payments' })
  })

  it('links back to onboarding when the previous account never finished it', async () => {
    const org = await connectedOrg('onboarding_incomplete')
    await disconnect(org.owner, org)

    expect(await connect(org.owner, org)).toEqual({ onboardingUrl: expect.any(String) })
  })

  it('replaces the previous account with a new one on request', async () => {
    const org = await connectedOrg('can_take_payments')
    const previous = await accountIdOf(org)
    await disconnect(org.owner, org)

    const { onboardingUrl } = await connectNew(org.owner, org)

    const accountId = await accountIdOf(org)
    expect(accountId).not.toBe(previous)
    expect(org.payments.accounts.get(accountId)).toMatchObject({ country: 'DE' })
    expect(onboardingUrl).toEqual(expect.any(String))
    expect(org.payments.links.at(-1)?.accountId).toBe(accountId)
    expect(await status(org.owner, org)).toMatchObject({ state: 'onboarding_incomplete' })
  })

  it('refuses a new account while one is connected', async () => {
    const org = await connectedOrg('can_take_payments')
    const accountId = await accountIdOf(org)

    await expect(connectNew(org.owner, org)).rejects.toMatchObject({
      code: 'PAYMENT_ACCOUNT_CONNECTED',
    })
    expect(await accountIdOf(org)).toBe(accountId)
  })

  it.each(ownerOnly)('refuses a new account to %s with %s', async (caller, refusal) => {
    const org = await connectedOrg('can_take_payments')
    const accountId = await accountIdOf(org)
    await disconnect(org.owner, org)
    const context = await contextOf(caller, org)

    await expect(connectNew(context, org)).rejects.toMatchObject({ code: refusal })
    expect(await storedOf(org)).toEqual({ provider: 'stripe', accountId, connectedAt: null })
  })
})
