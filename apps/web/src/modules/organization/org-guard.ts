import type { QueryClient } from '@tanstack/react-query'
import { redirect } from '@tanstack/react-router'
import { isCode } from '#/lib/orpc-errors'
import { toSignIn } from '#/lib/redirect'
import { orpc } from '#/orpc/client'

/**
 * For a loader under an Org: the Org and the caller's role. Sends a signed-out
 * caller to sign in, and a non-Member to the Org page, which shows the same
 * not-found for an unknown slug and someone else's Org.
 */
export function loadMembership(
  queryClient: QueryClient,
  orgSlug: string,
  location: { href: string },
) {
  return queryClient
    .fetchQuery(orpc.org.get.queryOptions({ input: { orgSlug } }))
    .catch((error) => {
      if (isCode(error, 'UNAUTHORIZED')) throw toSignIn(location)
      if (isCode(error, 'NOT_FOUND')) throw redirect({ to: '/orgs/$orgSlug', params: { orgSlug } })
      throw error
    })
}
