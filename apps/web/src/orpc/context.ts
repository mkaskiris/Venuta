import { currentRequestScope } from '#/lib/request-scope'
import type { ORPCContext } from './procedures'

/**
 * The oRPC context for the current request. Auth comes from the request scope
 * (src/start.ts), so it shares the request's single database connection and
 * is only opened if a procedure needs it.
 */
export function createORPCContext(headers: Headers): ORPCContext {
  const scope = currentRequestScope()
  return { headers, getAuth: () => scope.getAuth() }
}
