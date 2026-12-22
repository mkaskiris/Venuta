import { currentRequestScope } from '#/request-scope.server'
import type { ORPCContext } from './procedures'

/**
 * The oRPC context for the current request. The database and auth come from the request scope
 * (src/start.ts), so it shares the request's single database connection and
 * is only opened if a procedure needs it.
 */
export function createORPCContext(headers: Headers): ORPCContext {
  const scope = currentRequestScope()
  return {
    headers,
    getDb: () => scope.getDb(),
    getAuth: () => scope.getAuth(),
    mailer: scope.mailer,
    imageStore: scope.imageStore,
    imageUrl: scope.imageUrl,
    payments: scope.payments,
    baseUrl: scope.baseUrl,
  }
}
