// Better Auth owns `person`, sessions, accounts and its /api/auth endpoints.
// Use its default flows and documented extension points (config, disabledPaths,
// databaseHooks); app code reads its tables but never writes them (ADR 0001).
// An edge case inside Better Auth itself is upstream's to fix, not a bug in ours.
import {
  claimTickets,
  createProfile,
  imageUrl,
  imageUrlLimits,
  type Mailer,
  orgName,
  orgNameLimits,
  orgSlug,
  orgSupportEmail,
  orgTermsUrl,
} from '@venuta/core'
import { type Db, schema } from '@venuta/db'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { emailOTP } from 'better-auth/plugins/email-otp'
import { organization } from 'better-auth/plugins/organization'
import { tanstackStartCookies } from 'better-auth/tanstack-start'
import { z } from 'zod'
import { canEditOrgContact, invitableRoles, memberRoles } from '#/auth/roles'
import { sameSitePath, verifyEmailPath } from '#/lib/redirect'
import { sendChangedTicket } from '#/modules/event/send-after-commit'
import {
  existingAccountEmail,
  invitationEmail,
  passwordResetEmail,
  signInCodeEmail,
  verificationEmail,
} from './emails.server'
import { minPasswordLength } from './password'

/**
 * Limits on emails to one recipient, so repeated requests can't flood a
 * mailbox: one existing-account email, and one password reset email, per
 * Person per 15 minutes; three invitation emails per address per hour, across
 * all Orgs. Sign-in codes allow one per minute and five per hour per address.
 */
const onePer15Minutes = { max: 1, windowMs: 15 * 60 * 1000 }
const invitationEmailLimit = { max: 3, windowMs: 60 * 60 * 1000 }

const codeResendMs = 60_000
const codeEmailLimit = { max: 5, windowMs: 60 * 60 * 1000 }
const codeLimitKey = (email: string) => `sign-in-code-email:${email.toLowerCase()}`
const codeHistoryKey = (email: string) => `sign-in-code-history:${email.toLowerCase()}`

export interface CreateAuthOptions {
  db: Db
  mailer: Mailer
  /** Public origin of the app, e.g. http://localhost:3000. Verification links point here. */
  baseUrl: string
  secret: string
}

/**
 * Better Auth with password and emailed code sign-in. Better Auth's user is our Person
 * (table `person`). Its Profile is created in `databaseHooks.user.create.after`,
 * which Better Auth runs after the Person is committed. If creating the Profile
 * fails, the error is logged and sign-up answers as usual (and still sends the
 * verification email), as Better Auth does when that email fails. The Person
 * then has no Profile until `getOrCreateProfile` creates it on first read.
 */
export function createAuth({ db, mailer, baseUrl, secret }: CreateAuthOptions) {
  async function recentSends(identifier: string): Promise<number> {
    const { adapter } = await auth.$context
    return adapter.count({
      model: 'verification',
      where: [
        { field: 'identifier', value: identifier },
        { field: 'expiresAt', operator: 'gt', value: new Date() },
      ],
    })
  }

  async function recordSend(identifier: string, recipient: string, windowMs: number) {
    const { internalAdapter } = await auth.$context
    await internalAdapter.createVerificationValue({
      identifier,
      value: recipient,
      expiresAt: new Date(Date.now() + windowMs),
    })
  }

  /**
   * Sends a `kind` of email to `recipient` (e.g. a Person id) only while fewer
   * than `limit.max` were sent to it in the last `limit.windowMs`. Each send is
   * recorded in the verification table only once it succeeds, so a failed send
   * doesn't count against the retry.
   */
  async function sendWithinLimit(
    kind: string,
    recipient: string,
    limit: { max: number; windowMs: number },
    send: () => Promise<void>,
  ) {
    const identifier = `${kind}:${recipient}`
    if ((await recentSends(identifier)) >= limit.max) return
    await send()
    await recordSend(identifier, recipient, limit.windowMs)
  }

  const auth = betterAuth({
    baseURL: baseUrl,
    secret,
    database: drizzleAdapter(db, {
      provider: 'pg',
      transaction: true,
      schema: {
        person: schema.person,
        authSession: schema.authSession,
        account: schema.account,
        verification: schema.verification,
        rateLimit: schema.rateLimit,
        organization: schema.organization,
        member: schema.member,
        invitation: schema.invitation,
      },
    }),
    databaseHooks: {
      session: {
        create: {
          after: async (session) => {
            const { internalAdapter } = await auth.$context
            const person = await internalAdapter.findUserById(session.userId)
            if (!person?.emailVerified) return
            const changes = await claimTickets(db, person.id, person.email)
            for (const change of changes) await sendChangedTicket({ db, mailer, baseUrl }, change)
          },
        },
      },
      user: {
        create: {
          // The Profile is what the app shows. It starts from the name and
          // photo the Person signed up with, cleaned to the Profile's rules.
          after: async (person) => {
            try {
              await createProfile(db, person)
            } catch (error) {
              console.error(`Creating the Profile of Person ${person.id} failed`, error)
            }
          },
        },
      },
    },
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
        await sendWithinLimit('existing-account-email', user.id, onePer15Minutes, async () =>
          mailer.send(
            await existingAccountEmail({
              to: user.email,
              signInUrl: `${baseUrl}/sign-in`,
              forgotPasswordUrl: `${baseUrl}/forgot-password`,
            }),
          ),
        )
      },
      // Better Auth's default reset flow: the same answer for any address, a
      // single-use link that expires in 1 hour, 3 requests per minute per IP.
      // On top, at most one reset email per Person per 15 minutes, so requests
      // from many IPs can't flood a mailbox. Better Auth still answers the same
      // and stores a token for each request, but only the first is emailed;
      // that link keeps working for its hour.
      // Accepted residual (VEN-16): awaiting the Mailer makes a known address
      // answer slower than an unknown one.
      sendResetPassword: async ({ user, url }) => {
        await sendWithinLimit('reset-password-email', user.id, onePer15Minutes, async () =>
          mailer.send(await passwordResetEmail({ to: user.email, url })),
        )
      },
      // Resetting is how a mailbox owner takes back an address someone else
      // signed up with first, so it signs out everyone else.
      revokeSessionsOnPasswordReset: true,
      // Opening the link proves the mailbox, as Better Auth's own email-OTP
      // reset does. The token is tied to the Person id, not the address, so a
      // future change-email flow must invalidate pending reset tokens.
      onPasswordReset: async ({ user }) => {
        if (user.emailVerified) return
        const { internalAdapter } = await auth.$context
        await internalAdapter.updateUser(user.id, { emailVerified: true })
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
        // redirect there after a successful sign-in. A sign-up's same-site
        // `redirect` is kept, for the page to send the Person back to.
        const link = new URL(url)
        link.searchParams.set(
          'callbackURL',
          verifyEmailLanding(link.searchParams.get('callbackURL')),
        )
        await mailer.send(await verificationEmail({ to: user.email, url: link.toString() }))
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== '/email-otp/send-verification-otp') return
        if (ctx.body?.type !== 'sign-in') throw new APIError('BAD_REQUEST')
        const email = z.email().safeParse(ctx.body.email).data
        if (!email) throw new APIError('BAD_REQUEST')
        // Refuse before the plugin rotates the code. A limited request must
        // leave the existing code and its resend reservation alone.
        if ((await recentSends(codeHistoryKey(email))) >= codeEmailLimit.max) {
          throw APIError.from('TOO_MANY_REQUESTS', {
            code: 'TOO_MANY_SIGN_IN_CODES',
            message: "You've requested too many codes. Try again later.",
          })
        }
        const identifier = codeLimitKey(email)
        await ctx.context.adapter.deleteMany({
          model: 'verification',
          where: [
            { field: 'identifier', value: identifier },
            { field: 'expiresAt', operator: 'lte', value: new Date() },
          ],
        })
        const reserved = await ctx.context.internalAdapter.reserveVerificationValue({
          identifier,
          value: email,
          // Hold the reservation through slow delivery, then shorten it to one minute.
          expiresAt: new Date(Date.now() + codeEmailLimit.windowMs),
        })
        return reserved ? undefined : ctx.json({ success: true })
      }),
    },
    disabledPaths: [
      // Only sign-in uses codes. Password resets and verification still use links.
      '/email-otp/check-verification-otp',
      '/email-otp/verify-email',
      '/email-otp/request-password-reset',
      '/forget-password/email-otp',
      '/email-otp/reset-password',
      '/email-otp/request-email-change',
      '/email-otp/change-email',
      // The anonymous resend would let anyone send a link that verifies someone
      // else's password. Resending is a sign-in instead (sendOnSignIn).
      '/send-verification-email',
      // The app never writes `person` (Better Auth's table). A Person edits
      // their name and photo on their Profile, through profile.update (oRPC).
      '/update-user',
    ],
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
    plugins: [
      emailOTP({
        sendVerificationOTP: async ({ email, otp, type }): Promise<void> => {
          if (type !== 'sign-in') return
          const { internalAdapter } = await auth.$context
          try {
            await mailer.send(await signInCodeEmail({ to: email, otp }))
          } catch (error) {
            await internalAdapter.deleteVerificationByIdentifier(codeLimitKey(email))
            throw error
          }
          await recordSend(codeHistoryKey(email), email, codeEmailLimit.windowMs)
          await internalAdapter.updateVerificationByIdentifier(codeLimitKey(email), {
            expiresAt: new Date(Date.now() + codeResendMs),
          })
        },
      }),
      // An Org and its Members. The URL slug, not the session's active Org,
      // says which Org a page is about; org-scoped oRPC procedures resolve it.
      organization({
        roles: memberRoles,
        creatorRole: 'owner',
        schema: {
          member: { fields: { userId: 'personId' } },
          organization: {
            additionalFields: {
              supportEmail: { type: 'string', required: true },
              termsUrl: { type: 'string', required: false },
            },
          },
        },
        // Invitations use the plugin's flow as shipped: owners and admins invite
        // and revoke (`invitation: ["create", "cancel"]`), an invitation expires
        // after 48 hours, and only a Person signed in with the invited address
        // can accept it. The emailed link opens /invitations/<id>.
        // An address has at most one pending invitation per Org: inviting it
        // again cancels the old one, whose link then shows "no longer valid".
        cancelPendingInvitationsOnReInvite: true,
        // At most 3 invitation emails per address per hour, across all Orgs, so
        // owners of many Orgs can't flood a mailbox. Over the limit the
        // invitation is still created; the invitee finds it on the home page
        // once signed in.
        // Accepted residual: a failed send is only logged (the plugin's
        // runInBackgroundOrAwait catches it), and the invite still succeeds.
        // The invitation exists and the invitee sees it on the home page.
        sendInvitationEmail: async ({ id, email, role }) => {
          await sendWithinLimit(
            'invitation-email',
            email.toLowerCase(),
            invitationEmailLimit,
            async () =>
              mailer.send(
                await invitationEmail({ to: email, role, url: `${baseUrl}/invitations/${id}` }),
              ),
          )
        },
        organizationHooks: {
          beforeCreateOrganization: async ({ organization }) => {
            if (!orgSlug.safeParse(organization.slug).success) {
              throw hookError(
                'INVALID_ORG_SLUG',
                'The slug must be 3 to 48 lowercase letters, digits and single hyphens.',
              )
            }
            const name = validName(organization.name)
            rejectMetadata(organization.metadata)
            // The plugin stores `{ ...body, ...data }`, so a logo is checked here too.
            const data: Partial<OrgData> & { name: string } = {
              name,
              ...validContact(organization),
            }
            if (organization.logo != null) data.logo = validLogo(organization.logo)
            return { data }
          },
          // The plugin lets the owner invite another owner; Venuta doesn't. Runs
          // after the plugin's permission checks.
          beforeCreateInvitation: async ({ invitation }) => {
            if (!(invitableRoles as readonly string[]).includes(invitation.role)) {
              throw hookError(
                'INVITATION_ROLE_NOT_ALLOWED',
                'An invitation can make someone an admin or staff.',
              )
            }
          },
          // Owners and admins only: the plugin checks `organization: ["update"]`.
          beforeUpdateOrganization: async ({ organization, member }) => {
            // `/orgs/<slug>` links must keep working, so a slug never changes, even
            // to itself. A slug another Org has fails earlier, in the plugin.
            if ('slug' in organization) {
              throw hookError('ORG_SLUG_IMMUTABLE', "An Org's slug can't be changed.")
            }
            rejectMetadata(organization.metadata)
            const contact = validContact(organization)
            if (Object.keys(contact).length > 0 && !canEditOrgContact(member.role)) {
              throw APIError.from('FORBIDDEN', {
                code: 'ORG_CONTACT_OWNER_ONLY',
                message: "Only the owner can change the Org's support email and terms URL.",
              })
            }
            const data: Partial<OrgData> = contact
            if (organization.name !== undefined) data.name = validName(organization.name)
            if (organization.logo !== undefined) data.logo = validLogo(organization.logo)
            return { data }
          },
        },
      }),
      tanstackStartCookies(),
    ],
  })
  /** The confirmation page, with the `redirect` that `callbackURL` gave it if it is a same-site path. */
  function verifyEmailLanding(callbackURL: string | null) {
    const callback = new URL(callbackURL ?? '/', baseUrl)
    const redirect =
      callback.pathname === '/verify-email'
        ? sameSitePath(callback.searchParams.get('redirect'))
        : undefined
    return verifyEmailPath(redirect)
  }

  return auth
}

export type Auth = ReturnType<typeof createAuth>

/** The codes our hooks below throw, beside the plugin's own. */
export type HookErrorCode =
  | 'TOO_MANY_SIGN_IN_CODES'
  | 'INVALID_ORG_NAME'
  | 'INVALID_ORG_SLUG'
  | 'INVALID_ORG_LOGO'
  | 'ORG_METADATA_NOT_SUPPORTED'
  | 'ORG_SLUG_IMMUTABLE'
  | 'INVALID_ORG_SUPPORT_EMAIL'
  | 'INVALID_ORG_TERMS_URL'
  | 'ORG_CONTACT_OWNER_ONLY'
  | 'INVITATION_ROLE_NOT_ALLOWED'

function hookError(code: HookErrorCode, message: string) {
  return APIError.from('BAD_REQUEST', { code, message })
}

/** An Org's name, trimmed, or a BAD_REQUEST with INVALID_ORG_NAME. */
function validName(name: unknown) {
  const parsed = orgName.safeParse(name)
  if (!parsed.success) {
    throw hookError(
      'INVALID_ORG_NAME',
      `The name must be 1 to ${orgNameLimits.max} characters, not counting spaces around it.`,
    )
  }
  return parsed.data
}

/** An Org's logo URL, trimmed; null clears it. Anything else is a BAD_REQUEST with INVALID_ORG_LOGO. */
function validLogo(logo: string | null) {
  if (logo === null) return null
  const parsed = imageUrl.safeParse(logo)
  if (!parsed.success) {
    throw hookError(
      'INVALID_ORG_LOGO',
      `The logo must be an http or https URL of up to ${imageUrlLimits.max} characters.`,
    )
  }
  return parsed.data
}

type OrgData = {
  name: string
  logo: string | null
  supportEmail: string
  termsUrl: string | null
}

/**
 * The support email and terms URL among `fields`, trimmed, keeping only those
 * given; a blank or null terms URL clears it. Invalid ones are a BAD_REQUEST.
 */
function validContact(fields: Record<string, unknown>) {
  const contact: Partial<Pick<OrgData, 'supportEmail' | 'termsUrl'>> = {}
  if (fields.supportEmail !== undefined) {
    const parsed = orgSupportEmail.safeParse(fields.supportEmail)
    if (!parsed.success) {
      throw hookError('INVALID_ORG_SUPPORT_EMAIL', 'The support email must be an email address.')
    }
    contact.supportEmail = parsed.data
  }
  const { termsUrl } = fields
  if (termsUrl === null || (typeof termsUrl === 'string' && termsUrl.trim() === '')) {
    contact.termsUrl = null
  } else if (termsUrl !== undefined) {
    const parsed = orgTermsUrl.safeParse(termsUrl)
    if (!parsed.success) {
      throw hookError('INVALID_ORG_TERMS_URL', 'The terms URL must be an https URL.')
    }
    contact.termsUrl = parsed.data
  }
  return contact
}

/** Nothing reads an Org's metadata yet, so nothing may write it. */
function rejectMetadata(metadata: unknown) {
  if (metadata !== undefined) {
    throw hookError('ORG_METADATA_NOT_SUPPORTED', 'Org metadata is not supported.')
  }
}
