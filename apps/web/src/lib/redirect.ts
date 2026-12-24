import { type LinkProps, redirect } from '@tanstack/react-router'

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

/**
 * `validateSearch` for a page that sends someone back to a same-site `redirect` afterwards.
 * A refused one is returned as undefined, because the router keeps the raw value of a missing key.
 */
export function redirectSearch(search: Record<string, unknown>): { redirect?: string | undefined } {
  return { redirect: sameSitePath(search.redirect) }
}

/** For a loader: sends a signed-out visitor to sign in, and back to `location` afterwards. */
export function toSignIn(location: { href: string }) {
  return redirect({ to: '/sign-in', search: { redirect: location.href } })
}

/** The pages for signing in. They carry the `redirect` they were given, and are never one themselves. */
const signInPages: unknown[] = [
  '/sign-in',
  '/sign-up',
  '/forgot-password',
  '/reset-password',
] satisfies LinkProps['to'][]

/** The search for a link to sign in that every page shows, leading back to `location` afterwards. */
export function signInSearch(location: { pathname: string; href: string; search: object }) {
  if (location.pathname === '/') return {}
  if (signInPages.includes(location.pathname)) return redirectSearch({ ...location.search })
  return redirectSearch({ redirect: location.href })
}
