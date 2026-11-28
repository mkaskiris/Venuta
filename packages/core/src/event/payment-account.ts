import { type Db, ok, type Result } from '@venuta/db'
import { disconnectPaymentAccount } from '../organization/index.ts'

/**
 * Whether the Org may disconnect its Stripe account. Lives in event, above
 * organization, because it will refuse while paid Ticket Types are on sale (VEN-58).
 */
export async function canDisconnectPayments(_db: Db, _orgId: string): Promise<Result<void>> {
  return ok(undefined)
}

/** Disconnects the Org's Stripe account once `canDisconnectPayments` allows it. */
export async function disconnectPayments(db: Db, orgId: string): Promise<Result<void>> {
  const allowed = await canDisconnectPayments(db, orgId)
  if (!allowed.ok) return allowed
  await disconnectPaymentAccount(db, orgId)
  return ok(undefined)
}
