/**
 * `value` if it is a path on this site, for a page to send someone back to;
 * otherwise undefined. Refuses `//host` and `/\host`, which browsers read as
 * another site.
 */
export function sameSitePath(value: unknown): string | undefined {
  return typeof value === 'string' && /^\/(?![/\\])/.test(value) ? value : undefined
}

/** `validateSearch` for a page that sends someone back to a same-site `redirect` afterwards. */
export function redirectSearch(search: Record<string, unknown>): { redirect?: string } {
  const redirect = sameSitePath(search.redirect)
  return redirect ? { redirect } : {}
}
