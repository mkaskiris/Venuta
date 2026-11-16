import { ORPCError, os } from '@orpc/server'
import { findOrgMembership } from '@venuta/core'
import type { Db } from '@venuta/db'
import { z } from 'zod'
import type { Auth } from '#/lib/auth'

/** What every oRPC call starts with. Build it with `createORPCContext` (#/orpc/context). */
export interface ORPCContext {
  headers: Headers
  /** The request's database connection, opened on first use. Pass it to core services. */
  getDb: () => Db
  /** The request's auth instance, created on first use. */
  getAuth: () => Auth
}

/** The signed-in Person, as Better Auth returns it. */
export type Person = Auth['$Infer']['Session']['user']

const base = os.$context<ORPCContext>()

/** Procedures that may be called anonymously; `context.person` is the session's Person or null. */
export const pub = base.use(async ({ context, next }) => {
  const session = await context.getAuth().api.getSession({ headers: context.headers })
  const person: Person | null = session?.user ?? null
  return next({ context: { person } })
})

/** Procedures that require a session; anonymous calls fail with UNAUTHORIZED. */
export const authed = pub.use(({ context, next }) => {
  if (!context.person) throw new ORPCError('UNAUTHORIZED')
  return next({ context: { person: context.person } })
})

/**
 * Procedures about one Org, named by its URL slug (`orgSlug` input). Resolves
 * the Org and the caller's Member role on the server: `context.org`,
 * `context.role`. An unknown slug and an Org the caller isn't a Member of both
 * fail with the same NOT_FOUND, so slugs can't be probed.
 */
export const orgScoped = authed
  .input(z.object({ orgSlug: z.string() }))
  .use(async ({ context, next }, { orgSlug }) => {
    const membership = await findOrgMembership(context.getDb(), orgSlug, context.person.id)
    if (!membership) throw new ORPCError('NOT_FOUND')
    return next({ context: { org: membership.org, role: membership.role } })
  })
