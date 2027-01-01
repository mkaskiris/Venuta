import { createHmac } from 'node:crypto'
import { notConfiguredPayments, type Payments } from '@venuta/core'
import { InMemoryMailer, type InMemoryPayments } from '@venuta/core/testing'
import { type Db, schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { handleStripeWebhook } from '#/modules/event/checkout-webhook.server'
import type { ORPCContext } from '#/orpc/procedures'
import { testBaseUrl, testImageUrl } from './auth'
import { testDb } from './db'
import { buy } from './event'

/** The webhook endpoint's secret in tests. */
const webhookSecret = 'whsec_test_secret'

/** A `checkout.session.completed` delivery for the Checkout `checkoutId` on `accountId`. */
export function checkoutCompleted(
  accountId: string,
  checkoutId: string,
  paid: { paymentId?: string; invoiceId?: string | null } = {},
) {
  return JSON.stringify({
    id: `evt_${checkoutId}`,
    object: 'event',
    type: 'checkout.session.completed',
    account: accountId,
    data: {
      object: {
        id: checkoutId,
        object: 'checkout.session',
        payment_intent: paid.paymentId ?? `pi_${checkoutId}`,
        invoice: paid.invoiceId ?? null,
      },
    },
  })
}

/** A `checkout.session.expired` delivery for the Checkout `checkoutId` on `accountId`. */
export function checkoutExpired(accountId: string, checkoutId: string) {
  return JSON.stringify({
    id: `evt_expired_${checkoutId}`,
    object: 'event',
    type: 'checkout.session.expired',
    account: accountId,
    data: {
      object: { id: checkoutId, object: 'checkout.session', payment_intent: null, invoice: null },
    },
  })
}

/** A `refund.created`, `.updated` or `.failed` delivery naming the refund `refundId` on `accountId`. */
export function refundChanged(
  accountId: string,
  refundId: string,
  type: 'created' | 'updated' | 'failed' = 'updated',
) {
  return JSON.stringify({
    id: `evt_${type}_${refundId}`,
    object: 'event',
    type: `refund.${type}`,
    account: accountId,
    // Venuta fetches the refund, so what the payload says of it doesn't matter.
    data: { object: { id: refundId, object: 'refund' } },
  })
}

/**
 * Delivers `payload` to the Stripe webhook endpoint, signed as Stripe documents
 * it (HMAC-SHA256 of `${timestamp}.${payload}`) with `secret`. `payments` is
 * the Stripe the handler fetches refunds from, and `db` another connection for a race.
 */
export function deliverStripeWebhook(
  payload: string,
  mailer: InMemoryMailer,
  {
    secret = webhookSecret,
    payments = notConfiguredPayments,
    db = testDb(),
  }: { secret?: string | undefined; payments?: Payments; db?: Db } = {},
) {
  const at = Math.floor(Date.now() / 1000)
  const signature = createHmac('sha256', secret).update(`${at}.${payload}`).digest('hex')
  const request = new Request(`${testBaseUrl}/api/stripe/webhook`, {
    method: 'POST',
    headers: { 'stripe-signature': `t=${at},v1=${signature}` },
    body: payload,
  })
  return handleStripeWebhook(request, {
    db,
    mailer,
    imageUrl: testImageUrl,
    payments,
    baseUrl: testBaseUrl,
    webhookSecret,
  })
}

/**
 * Buys the Org's paid Ticket Type with an invoice, pays it and delivers Stripe's
 * webhook. `refund` refunds it in Stripe as `buyAndPay`'s does.
 */
export async function buyInvoiced(
  buyer: ORPCContext,
  org: { accountId: string; code: string; paidTicketTypeId: string; payments: InMemoryPayments },
  mailer = new InMemoryMailer(),
) {
  const { checkoutId, orderId } = await buy(buyer, org, { needsInvoice: true })
  const invoiceId = org.payments.pay(org.accountId, checkoutId)
  await deliverStripeWebhook(checkoutCompleted(org.accountId, checkoutId, { invoiceId }), mailer)
  const [registration] = await testDb()
    .select({ id: schema.registration.id })
    .from(schema.registration)
    .where(eq(schema.registration.orderId, orderId))
  if (!invoiceId || !registration) throw new Error('No invoiced Registration')
  return {
    invoiceId,
    registrationId: registration.id,
    refund: refundIn(org, `pi_${checkoutId}`),
  }
}

/**
 * Buys `quantity` of the Org's paid Ticket Type in one Order, pays it and delivers Stripe's
 * webhook. Returns its Registrations' ids (the first as `registrationId`), its Stripe
 * payment's id, and `refund`, which makes a refund of it in Stripe with `status` and
 * delivers its webhook.
 */
export async function buyAndPay(
  buyer: ORPCContext,
  org: { accountId: string; code: string; paidTicketTypeId: string; payments: InMemoryPayments },
  quantity = 1,
) {
  const { checkoutId, orderId } = await buy(buyer, org, {
    tickets: [{ ticketTypeId: org.paidTicketTypeId, admits: { kind: 'event' }, quantity }],
  })
  await deliverStripeWebhook(checkoutCompleted(org.accountId, checkoutId), new InMemoryMailer())
  const paymentId = `pi_${checkoutId}`
  const registrations = await testDb()
    .select({ id: schema.registration.id })
    .from(schema.registration)
    .where(eq(schema.registration.orderId, orderId))
    .orderBy(schema.registration.id)
  const [first] = registrations
  if (!first) throw new Error('No paid Registration')
  return {
    registrationId: first.id,
    registrationIds: registrations.map(({ id }) => id),
    paymentId,
    refund: refundIn(org, paymentId),
  }
}

/** Makes a refund of the Org's Stripe payment `paymentId` with `status` and delivers its webhook. */
function refundIn(org: { accountId: string; payments: InMemoryPayments }, paymentId: string) {
  return async (amountCents: number, status: 'pending' | 'succeeded' | 'failed') => {
    const refundId = org.payments.refund(org.accountId, paymentId, amountCents)
    org.payments.updateRefund(refundId, { status })
    await deliverStripeWebhook(refundChanged(org.accountId, refundId), new InMemoryMailer(), {
      payments: org.payments,
    })
  }
}
