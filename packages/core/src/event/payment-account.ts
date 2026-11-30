import { type Db, fail, ok, type Result } from '@venuta/db'
import * as ticketTypes from '@venuta/db/event/ticket-type.repository'
import { disconnectPaymentAccount, paymentAccountStatus } from '../organization/index.ts'
import type { Payments } from '../payments/payments.ts'

/** Whether the Org's Stripe account can take payments now, read live. */
export async function canTakePayments(db: Db, payments: Payments, orgId: string) {
  const status = await paymentAccountStatus(db, payments, orgId)
  return status.ok && status.value.state === 'can_take_payments'
}

/**
 * Disconnects the Org's Stripe account, but not while a Published Event that
 * hasn't ended has a Ticket Type priced above 0. Lives in event, above
 * organization, to read Ticket Types.
 */
export async function disconnectPayments(
  db: Db,
  orgId: string,
): Promise<Result<void, 'PAID_TICKETS_ON_SALE'>> {
  if (await ticketTypes.hasPaid(db, orgId, { onSaleAt: new Date() })) {
    return fail('PAID_TICKETS_ON_SALE')
  }
  await disconnectPaymentAccount(db, orgId)
  return ok(undefined)
}
