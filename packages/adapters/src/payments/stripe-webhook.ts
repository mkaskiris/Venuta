import type { CheckoutCompleted, CheckoutExpired, RefundChanged } from '@venuta/core'
import Stripe from 'stripe'

/** A webhook delivery: refused when its signature doesn't check out, else what it says, if Venuta acts on it. */
export type StripeWebhook =
  | { verified: false }
  | {
      verified: true
      checkout:
        | ({ type: 'completed' } & CheckoutCompleted)
        | ({ type: 'expired' } & CheckoutExpired)
        | null
      refund: RefundChanged | null
    }

// SubtleCrypto runs on Workers as well as Node.
const crypto = Stripe.createSubtleCryptoProvider()

const nothing = { verified: true, checkout: null, refund: null } as const

/**
 * Reads a delivery to the Connect webhook endpoint, signed with `secret`.
 * Venuta acts only on these from a connected account:
 * `checkout.session.completed` and `.expired` (Checkout takes only instant
 * methods, so completed always means the buyer paid), and `refund.created`,
 * `.updated` and `.failed`, which only name the refund for Venuta to fetch.
 */
export async function readStripeWebhook(
  payload: string,
  signature: string | null,
  secret: string,
): Promise<StripeWebhook> {
  let event: Stripe.Event
  try {
    event = await Stripe.webhooks.constructEventAsync(
      payload,
      signature ?? '',
      secret,
      undefined,
      crypto,
    )
  } catch (error) {
    if (error instanceof Stripe.errors.StripeSignatureVerificationError) return { verified: false }
    throw error
  }
  if (!event.account) return nothing
  if (
    event.type === 'refund.created' ||
    event.type === 'refund.updated' ||
    event.type === 'refund.failed'
  ) {
    return { ...nothing, refund: { accountId: event.account, refundId: event.data.object.id } }
  }
  if (event.type === 'checkout.session.expired') {
    const session = event.data.object
    return {
      ...nothing,
      checkout: { type: 'expired', accountId: event.account, checkoutId: session.id },
    }
  }
  if (event.type !== 'checkout.session.completed') return nothing
  const session = event.data.object
  return {
    ...nothing,
    checkout: {
      type: 'completed',
      accountId: event.account,
      checkoutId: session.id,
      paymentId: idOf(session.payment_intent, session.id),
      invoiceId: session.invoice === null ? null : idOf(session.invoice, session.id),
    },
  }
}

function idOf(field: string | { id?: string } | null, sessionId: string): string {
  const id = typeof field === 'string' ? field : field?.id
  if (!id) throw new Error(`Checkout Session ${sessionId} has no payment`)
  return id
}
