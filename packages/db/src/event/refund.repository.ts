import { and, eq, sql } from 'drizzle-orm'
import type { Db } from '../index.ts'
import { payment, refund } from './event.schema.ts'

type Recorded = Pick<
  typeof refund.$inferInsert,
  'providerRefundId' | 'amountCents' | 'status' | 'createdAt'
>

/**
 * Stores the refund as the provider returned it, on the payment
 * `providerPaymentId` of the Stripe account `accountId`, overwriting what was
 * stored for it. The stored payment names the Org, so a refund of a payment
 * Venuta doesn't have changes nothing. False when nothing was stored.
 */
export async function upsert(
  db: Db,
  id: string,
  accountId: string,
  providerPaymentId: string,
  recorded: Recorded,
): Promise<boolean> {
  const stored = await db
    .insert(refund)
    .select(
      db
        .select({
          id: sql`${id}`.as('id'),
          organizationId: payment.organizationId,
          paymentId: payment.id,
          providerRefundId: sql`${recorded.providerRefundId}`.as('provider_refund_id'),
          amountCents: sql`${recorded.amountCents}::bigint`.as('amount_cents'),
          status: sql`${recorded.status}`.as('status'),
          createdAt: sql`${recorded.createdAt.toISOString()}::timestamptz`.as('created_at'),
        })
        .from(payment)
        .where(
          and(
            eq(payment.provider, 'stripe'),
            eq(payment.providerAccountId, accountId),
            eq(payment.providerPaymentId, providerPaymentId),
          ),
        ),
    )
    .onConflictDoUpdate({
      target: refund.providerRefundId,
      set: {
        amountCents: sql`excluded.amount_cents`,
        status: sql`excluded.status`,
        createdAt: sql`excluded.created_at`,
      },
      // Stripe never reuses a refund id across accounts; this keeps one Org's row out of another's reach.
      setWhere: sql`${refund.organizationId} = excluded.org_id and ${refund.paymentId} = excluded.payment_id`,
    })
    .returning({ id: refund.id })
  return stored.length > 0
}
