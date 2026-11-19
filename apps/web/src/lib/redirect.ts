/**
 * `value` if it is a path on this site, for a page to send someone back to;
 * otherwise undefined. Decides by resolving it, as browsers do: `//host`,
 * `/\host` and `/\t/host` all lead to another site.
 */
export function sameSitePath(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.startsWith('/')) return undefined
  const base = 'http://x'
  return URL.parse(value, base)?.origin === base ? value : undefined
}

/** `validateSearch` for a page that sends someone back to a same-site `redirect` afterwards. */
export function redirectSearch(search: Record<string, unknown>): { redirect?: string } {
  const redirect = sameSitePath(search.redirect)
  return redirect ? { redirect } : {}
}

/** The page that asks a new Person to confirm their email, keeping where to send them after. */
export function verifyEmailPath(redirect?: string) {
  return redirect ? `/verify-email?${new URLSearchParams({ redirect })}` : '/verify-email'
}
