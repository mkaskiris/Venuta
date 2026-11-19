import { redirect } from '@tanstack/react-router'

/**
 * `value` if it is a path on this site, for a page to send someone back to;
 * otherwise undefined. Decides by resolving it, as browsers do: `//host`,
 * `/\host` and `/\t/host` all lead to another site.
 */
export function sameSitePath(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.startsWith('/')) return undefined
  // Two bases, so a value that names the base's own host still fails one of them.
  const stays = (base: string) => URL.parse(value, base)?.origin === base
  return stays('http://a.invalid') && stays('http://b.invalid') ? value : undefined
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

/** For a loader: sends a signed-out visitor to sign in, and back to `location` afterwards. */
export function toSignIn(location: { href: string }) {
  return redirect({ to: '/sign-in', search: { redirect: location.href } })
}
