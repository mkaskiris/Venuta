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

type SignInSearch = ReturnType<typeof redirectSearch> & { method?: 'code' | undefined }

/** The sign-in page's `validateSearch`. It starts with the password unless `method` is `code`. */
export function validateSignInSearch(search: Record<string, unknown>): SignInSearch {
  return { ...redirectSearch(search), method: search.method === 'code' ? 'code' : undefined }
}

/** For a loader: sends a signed-out visitor to sign in, and back to `location` afterwards. */
export function toSignIn(location: { href: string }, method?: SignInSearch['method']) {
  return redirect({ to: '/sign-in', search: { redirect: location.href, method } })
}

const signInPages: unknown[] = [
  '/sign-in',
  '/sign-up',
  '/forgot-password',
  '/reset-password',
] satisfies LinkProps['to'][]

/** For a sign-in link on any page: leads back to `location`, or to where a sign-in page itself leads. */
export function signInSearch(location: { pathname: string; href: string; search: object }) {
  if (location.pathname === '/') return {}
  if (signInPages.includes(location.pathname)) return redirectSearch({ ...location.search })
  return redirectSearch({ redirect: location.href })
}
