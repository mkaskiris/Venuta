import type { CheckoutCompleted, CheckoutExpired } from '@venuta/core'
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
    }

// SubtleCrypto runs on Workers as well as Node.
const crypto = Stripe.createSubtleCryptoProvider()

/**
 * Reads a delivery to the Connect webhook endpoint, signed with `secret`.
 * Venuta acts only on `checkout.session.completed` and `.expired` from a
 * connected account: Checkout takes only instant methods, so completed always
 * means the buyer paid.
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
  if (!event.account) return { verified: true, checkout: null }
  if (event.type === 'checkout.session.expired') {
    const session = event.data.object
    return {
      verified: true,
      checkout: { type: 'expired', accountId: event.account, checkoutId: session.id },
    }
  }
  if (event.type !== 'checkout.session.completed') return { verified: true, checkout: null }
  const session = event.data.object
  return {
    verified: true,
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
