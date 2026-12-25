import { isDefinedError, ORPCError } from '@orpc/client'
import { notFound } from '@tanstack/react-router'
import { m } from '#/paraglide/messages'

/** Whether `error` is an oRPC error with `code`, e.g. UNAUTHORIZED in a route loader. */
export function isCode(error: unknown, code: string) {
  return error instanceof ORPCError && error.code === code
}

/** Whether the server answered no (any 4xx), so asking again can't help. */
export function isRefusal(error: unknown) {
  return error instanceof ORPCError && error.status >= 400 && error.status < 500
}

/** For a loader's read: shows the route's not-found page when the server answers NOT_FOUND. */
export function notFoundIfMissing(error: unknown): never {
  if (isCode(error, 'NOT_FOUND')) throw notFound()
  throw error
}

/** A failed write's message: its business error's, or the generic one for anything else. */
export function errorMessage<E>(error: E) {
  if (!error) return null
  return isDefinedError(error) ? error.message : m.auth_something_wrong()
}
