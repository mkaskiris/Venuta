import { type Db, fail, ok, type Result } from '@venuta/db'
import * as ticketTypes from '@venuta/db/event/ticket-type.repository'
import { disconnectPaymentAccount, paymentAccountStatus } from '../organization/index.ts'
import type { Payments } from '../payments/payments.ts'
import { type Currency, defaultCurrencyOf } from './currency.ts'

/** The Org's Stripe account as Stripe reports it now, or null when none is connected or Stripe can't say. */
async function connectedAccount(db: Db, payments: Payments, orgId: string) {
  const status = await paymentAccountStatus(db, payments, orgId)
  return status.ok && 'defaultCurrency' in status.value ? status.value : null
}

/** A new Event's currency: the Org's Stripe account's default currency, read live, else EUR. */
export async function accountCurrency(
  db: Db,
  payments: Payments,
  orgId: string,
): Promise<Currency> {
  const account = await connectedAccount(db, payments, orgId)
  return defaultCurrencyOf(account?.defaultCurrency ?? null)
}

/** Whether the Org's Stripe account can take payments now, read live. */
export async function canTakePayments(db: Db, payments: Payments, orgId: string) {
  const account = await connectedAccount(db, payments, orgId)
  return account?.state === 'can_take_payments'
}

/**
 * Whether the Org may disconnect its Stripe account: not while a Published
 * Event that hasn't ended has a Ticket Type priced above 0. Lives in event,
 * above organization, to read Ticket Types.
 */
export async function canDisconnectPayments(
  db: Db,
  orgId: string,
): Promise<Result<void, 'PAID_TICKETS_ON_SALE'>> {
  if (await ticketTypes.hasPaidOnSale(db, orgId, new Date())) return fail('PAID_TICKETS_ON_SALE')
  return ok(undefined)
}

/** Disconnects the Org's Stripe account once `canDisconnectPayments` allows it. */
export async function disconnectPayments(
  db: Db,
  orgId: string,
): Promise<Result<void, 'PAID_TICKETS_ON_SALE'>> {
  const allowed = await canDisconnectPayments(db, orgId)
  if (!allowed.ok) return allowed
  await disconnectPaymentAccount(db, orgId)
  return ok(undefined)
}
