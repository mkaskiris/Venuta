import { ORPCError, os } from '@orpc/server'
import {
  findOrgMembership,
  type ImageStore,
  type ImageUrl,
  type Mailer,
  type Payments,
} from '@venuta/core'
import type { Db } from '@venuta/db'
import { z } from 'zod'
import type { Auth } from '#/auth/auth.server'

/** What every oRPC call starts with. Build it with `createORPCContext` (#/orpc/context). */
export interface ORPCContext {
  headers: Headers
  /** The request's database connection, opened on first use. Pass it to core services. */
  getDb: () => Db
  /** The request's auth instance, created on first use. */
  getAuth: () => Auth
  mailer: Mailer
  imageStore: ImageStore
  imageUrl: ImageUrl
  /** The Org's account with the payment provider (Stripe). */
  payments: Payments
  /** Public origin of the app, e.g. http://localhost:3000. Links in emails point here. */
  baseUrl: string
}

/** The signed-in Person, as Better Auth returns it. */
export type Person = Auth['$Infer']['Session']['user']

/**
 * Every procedure starts here, so every caller (the HTTP endpoints and SSR's
 * in-process client) logs its bugs: errors that become a 5xx, thrown or from
 * output validation. A 4xx `ORPCError` is an expected outcome and isn't logged.
 * Use it directly only for procedures that need no session, like `health`.
 */
export const base = os.$context<ORPCContext>().use(async ({ next, path }) => {
  try {
    return await next()
  } catch (error) {
    if (!(error instanceof ORPCError) || error.status >= 500) {
      console.error(`oRPC procedure ${path.join('.')} failed:`, error)
    }
    throw error
  }
})

/**
 * Procedures that may be called anonymously; `context.person` is the session's Person or null, and
 * `context.signedInAt` when that session began.
 */
export const pub = base.use(async ({ context, next }) => {
  const session = await context.getAuth().api.getSession({ headers: context.headers })
  const person: Person | null = session?.user ?? null
  const signedInAt = session?.session.createdAt ?? null
  return next({ context: { person, signedInAt } })
})

type SignedOutRefusal = 'UNAUTHORIZED' | 'NOT_FOUND'

function signedInOr(refusal: SignedOutRefusal) {
  return pub.use(({ context, next }) => {
    const { person, signedInAt } = context
    if (!person || !signedInAt) throw new ORPCError(refusal)
    return next({ context: { person, signedInAt } })
  })
}

/** Procedures that require a session; anonymous calls fail with UNAUTHORIZED. */
export const authed = signedInOr('UNAUTHORIZED')

/**
 * Procedures about one Org, named by its URL slug (`orgSlug` input), that take
 * the rest of `shape` as input too. Resolves the Org and the caller's Member
 * role on the server: `context.org`, `context.role`. An unknown slug and an
 * Org the caller isn't a Member of both fail with the same NOT_FOUND, so slugs
 * can't be probed. Anonymous calls fail with `signedOut`.
 */
export function orgScopedWith<T extends z.ZodRawShape>(
  shape: T,
  { signedOut = 'UNAUTHORIZED' }: { signedOut?: SignedOutRefusal } = {},
) {
  return signedInOr(signedOut)
    .input(z.object({ ...shape, orgSlug: z.string() }))
    .use(async ({ context, next }, input) => {
      // The schema above has orgSlug; TypeScript loses it in the generic shape.
      const { orgSlug } = input as { orgSlug: string }
      const membership = await findOrgMembership(context.getDb(), orgSlug, context.person.id)
      if (!membership) throw new ORPCError('NOT_FOUND')
      return next({ context: { org: membership.org, role: membership.role } })
    })
}

/** Procedures about one Org that take only its slug as input. See `orgScopedWith`. */
export const orgScoped = orgScopedWith({})
