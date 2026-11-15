import { ORPCError, os } from '@orpc/server'
import type { Db } from '@venuta/db'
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
