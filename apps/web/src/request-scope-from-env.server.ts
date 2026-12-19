import { LocalMailer } from '@venuta/adapters/mail'
import { StripePayments } from '@venuta/adapters/payments'
import { type Mailer, notConfiguredPayments, sendToEachLimited } from '@venuta/core'
import { env } from '#/env'
import { createRequestScope, type RequestScope } from './request-scope.server'

/** A request scope configured from the server environment. */
export function requestScopeFromEnv(): RequestScope {
  return createRequestScope({
    databaseUrl: env.DATABASE_URL,
    mailer: createMailer(env.MAILPIT_URL),
    payments: env.STRIPE_SECRET_KEY
      ? new StripePayments(env.STRIPE_SECRET_KEY)
      : notConfiguredPayments,
    baseUrl: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
  })
}

function createMailer(mailpitUrl: string | undefined): Mailer {
  if (mailpitUrl) return new LocalMailer({ baseUrl: mailpitUrl })
  const unconfigured = async (): Promise<never> => {
    throw new Error('No Mailer configured: set MAILPIT_URL (ResendMailer is not wired up yet)')
  }
  return {
    send: unconfigured,
    sendToEach: (message, recipients) => sendToEachLimited(unconfigured, message, recipients, 1),
  }
}
