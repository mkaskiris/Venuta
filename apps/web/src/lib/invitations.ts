import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import { authClient } from '#/lib/auth-client'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'

// Invitations are written through the organization plugin's endpoints
// (authClient) and read through oRPC, a page at a time, in the browser only:
// these queries have no loader.

/** Cursor paging shared by the Org's lists: each page names where the next starts. */
export const paging = {
  initialPageParam: undefined as string | undefined,
  getNextPageParam: (page: { nextCursor: string | null }) => page.nextCursor ?? undefined,
}

/** The Org's open invitations, for its owners and admins. */
export function orgInvitationsQuery(orgSlug: string) {
  return orpc.invitation.listOfOrg.infiniteOptions({
    input: (cursor: string | undefined) => ({ orgSlug, cursor }),
    ...paging,
  })
}

/** The signed-in Person's open invitations, to any Org. */
export function myInvitationsQuery() {
  return orpc.invitation.listMine.infiniteOptions({
    input: (cursor: string | undefined) => ({ cursor }),
    ...paging,
    retry: false,
  })
}

/**
 * One invitation, for the page its email links to. Resolves to the plugin's
 * `{ data, error }` so the page can tell signed-out (401) and someone else's
 * (403) apart. Not under the invitation lists' key: answering it navigates away.
 */
export function invitationQuery(id: string) {
  return queryOptions({
    queryKey: ['invitation', id],
    queryFn: () => authClient.organization.getInvitation({ query: { id } }),
    retry: false,
  })
}

/** The signed-in Person accepts or declines an invitation. */
export function useAnswerInvitation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({
      invitationId,
      answer,
    }: {
      invitationId: string
      answer: 'accept' | 'decline'
    }) => {
      const { error } =
        answer === 'accept'
          ? await authClient.organization.acceptInvitation({ invitationId })
          : await authClient.organization.rejectInvitation({ invitationId })
      if (error) throw error
    },
    // Drop it from the cached list now, so the home page doesn't show it while refetching.
    onSuccess: (_data, { invitationId }) => {
      queryClient.setQueryData(
        myInvitationsQuery().queryKey,
        (data) =>
          data && {
            ...data,
            pages: data.pages.map((page) => ({
              ...page,
              items: page.items.filter((invitation) => invitation.id !== invitationId),
            })),
          },
      )
    },
    // On failure too: the invitation may have expired or been revoked. An accepted
    // Org shows in the Org switcher.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: orpc.invitation.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.org.list.queryKey() }),
      ]),
  })
}

/** A role's name, as the Org's pages show it. */
export function roleLabel(role: string | null) {
  if (role === 'owner') return m.role_owner()
  if (role === 'admin') return m.role_admin()
  if (role === 'staff') return m.role_staff()
  return role ?? ''
}

export function formatExpiry(expiresAt: Date | string) {
  return new Date(expiresAt).toLocaleString(getLocale(), {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}
