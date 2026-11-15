import { ORPCError } from '@orpc/client'

/** Whether `error` is an oRPC error with `code`, e.g. UNAUTHORIZED in a route loader. */
export function isCode(error: unknown, code: string) {
  return error instanceof ORPCError && error.code === code
}
