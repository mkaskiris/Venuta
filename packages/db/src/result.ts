/**
 * Every reason an expected business failure can have, such as 'ALREADY_MEMBER'.
 * Starts empty; the first feature that needs one adds its code here and its
 * entry to the catalog in apps/web/src/lib/business-errors.ts. See
 * docs/adr/0002-expected-failures-are-returned-values.md.
 */
export type BusinessErrorCode = never

/**
 * What a repository or service returns when it can fail in an expected way:
 * the value, or the reason it failed. Only bugs are thrown.
 */
export type Result<T, R extends BusinessErrorCode = never> =
  | { ok: true; value: T }
  | { ok: false; reason: R }

/** A success carrying `value`. */
export function ok<T>(value: T): Result<T> {
  return { ok: true, value }
}

/** An expected failure for `reason`. */
export function fail<R extends BusinessErrorCode>(reason: R): Result<never, R> {
  return { ok: false, reason }
}
