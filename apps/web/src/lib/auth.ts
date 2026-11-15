import type { Mailer } from '@venuta/core'
import type { Db } from '@venuta/db'
import { betterAuth } from 'better-auth'
import { tanstackStartCookies } from 'better-auth/tanstack-start'
import { existingAccountEmail, verificationEmail } from './emails'
import { minPasswordLength } from './password'
import { personAdapter } from './person-adapter'

/** At most one existing-account email per Person in this window. */
const existingAccountEmailWindowMs = 15 * 60 * 1000

export interface CreateAuthOptions {
  db: Db
  mailer: Mailer
  /** Public origin of the app, e.g. http://localhost:3000. Verification links point here. */
  baseUrl: string
  secret: string
}

/**
 * Better Auth with email and password. Better Auth's user is our Person
 * (table `person`); its Profile is created in the same transaction.
 */
export function createAuth({ db, mailer, baseUrl, secret }: CreateAuthOptions) {
  const auth = betterAuth({
    baseURL: baseUrl,
    secret,
    database: personAdapter(db),
    user: { modelName: 'person' },
    session: { modelName: 'authSession', fields: { userId: 'personId' } },
    account: { fields: { userId: 'personId' } },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      // Accepted residual (Better Auth's default): an unverified sign-in answers
      // 403 with the right password and 401 with a wrong one, so signing up
      // then signing in can reveal whether an address was free.
      minPasswordLength,
      // A duplicate sign-up gets the same answer as a new one, and the owner is
      // told by email. This applies to any existing Person, verified or not, so
      // a second sign-up never gets a link that verifies the first one's password.
      // Throttled through the verification table, so repeated sign-ups can't
      // flood a mailbox; the response stays the same either way.
      onExistingUserSignUp: async ({ user }): Promise<void> => {
        const { internalAdapter } = await auth.$context
        const identifier = `existing-account-email:${user.id}`
        const last = await internalAdapter.findVerificationValue(identifier)
        if (last && last.expiresAt > new Date()) return
        await internalAdapter.createVerificationValue({
          identifier,
          value: user.id,
          expiresAt: new Date(Date.now() + existingAccountEmailWindowMs),
        })
        await mailer.send(existingAccountEmail({ to: user.email, signInUrl: `${baseUrl}/sign-in` }))
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      // Signing in unverified with the right password sends a fresh link. This
      // is how people resend: only whoever knows the password can ask.
      sendOnSignIn: true,
      sendVerificationEmail: async ({ user, url }) => {
        // Every link lands on the confirmation page, whichever flow sent it.
        // Sign-in can't pass it as callbackURL: Better Auth would also
        // redirect there after a successful sign-in.
        const link = new URL(url)
        link.searchParams.set('callbackURL', '/verify-email')
        await mailer.send(verificationEmail({ to: user.email, url: link.toString() }))
      },
    },
    // The anonymous resend would let anyone send a link that verifies someone
    // else's password. Resending is a sign-in instead (sendOnSignIn).
    disabledPaths: ['/send-verification-email'],
    rateLimit: {
      // Better Auth only enables it in production by default. Its built-in
      // sign-in rule (3 per 10s per IP) also limits resends.
      enabled: true,
      storage: 'database',
    },
    advanced: {
      // Set by Cloudflare and not spoofable there. Without it (local dev) all
      // clients share one bucket per path.
      ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },
    },
    plugins: [tanstackStartCookies()],
  })
  return auth
}

export type Auth = ReturnType<typeof createAuth>
