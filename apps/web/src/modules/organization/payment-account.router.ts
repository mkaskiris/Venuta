import { ORPCError } from '@orpc/server'
import {
  connectNewPaymentAccount,
  connectPaymentAccount,
  disconnectPayments,
  paymentAccountStatus,
  paymentCountry,
} from '@venuta/core'
import { canManagePayments } from '#/auth/roles'
import { errorsFor, orThrow } from '#/lib/business-errors'
import { type ORPCContext, orgScoped, orgScopedWith } from '#/orpc/procedures'

/** Stripe sends the owner back to Org settings, whether onboarding finished or its link expired. */
function onboardingUrls(context: ORPCContext, orgSlug: string) {
  const settings = `${context.baseUrl}/orgs/${orgSlug}/settings`
  return { returnUrl: settings, refreshUrl: settings }
}

const paymentsErrors = errorsFor('PAYMENTS_NOT_CONFIGURED', 'PAYMENT_ACCOUNT_UNREACHABLE')

/** The Org's Stripe account: every Member sees its status, only the owner connects or disconnects it. */
export const paymentAccount = {
  /** Read live from Stripe on every call. */
  status: orgScoped
    .errors(paymentsErrors)
    .handler(async ({ context, errors }) =>
      orThrow(
        await paymentAccountStatus(context.getDb(), context.payments, context.org.id),
        errors,
      ),
    ),

  /**
   * Connects the Org's previous account, or a new one in `country`, which only a
   * new one needs; `onboardingUrl` is set while Stripe needs details.
   */
  connect: orgScopedWith({ country: paymentCountry.optional() })
    .errors({ ...paymentsErrors, ...errorsFor('PAYMENT_COUNTRY_REQUIRED') })
    .handler(async ({ context, input, errors }) => {
      if (!canManagePayments(context.role)) throw new ORPCError('FORBIDDEN')
      return orThrow(
        await connectPaymentAccount(
          context.getDb(),
          context.payments,
          context.org,
          input.country,
          onboardingUrls(context, context.org.slug),
        ),
        errors,
      )
    }),

  /** Replaces the disconnected previous account with a new one in `country`, and connects it. */
  connectNew: orgScopedWith({ country: paymentCountry })
    .errors({ ...paymentsErrors, ...errorsFor('PAYMENT_ACCOUNT_CONNECTED') })
    .handler(async ({ context, input, errors }) => {
      if (!canManagePayments(context.role)) throw new ORPCError('FORBIDDEN')
      return orThrow(
        await connectNewPaymentAccount(
          context.getDb(),
          context.payments,
          context.org,
          input.country,
          onboardingUrls(context, context.org.slug),
        ),
        errors,
      )
    }),

  /** Stripe isn't told: the account stays as it is, and the Org keeps it as its previous one. */
  disconnect: orgScoped.handler(async ({ context, errors }) => {
    if (!canManagePayments(context.role)) throw new ORPCError('FORBIDDEN')
    orThrow(await disconnectPayments(context.getDb(), context.org.id), errors)
  }),
}
