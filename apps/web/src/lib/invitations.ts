import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import { authClient } from '#/lib/auth-client'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'

// Invitations are read and written through the organization plugin's
// endpoints (authClient), in the browser only: these queries have no loader.

/** Whether an invitation can still be accepted. The plugin lists expired and answered ones too. */
function isOpen(invitation: { status: string; expiresAt: Date | string }) {
  return invitation.status === 'pending' && new Date(invitation.expiresAt) > new Date()
}

/** The Org's open invitations, for its owners and admins. */
export function orgInvitationsQuery(organizationId: string) {
  return queryOptions({
    queryKey: ['invitations', 'org', organizationId],
    queryFn: async () => {
      const { data, error } = await authClient.organization.listInvitations({
        query: { organizationId },
      })
      if (error) throw error
      return data.filter(isOpen)
    },
  })
}

/** The signed-in Person's open invitations, to any Org. */
export function myInvitationsQuery() {
  return queryOptions({
    queryKey: ['invitations', 'mine'],
    queryFn: async () => {
      const { data, error } = await authClient.organization.listUserInvitations()
      if (error) throw error
      return data.filter(isOpen)
    },
    retry: false,
  })
}

/**
 * One invitation, for the page its email links to. Resolves to the plugin's
 * `{ data, error }` so the page can tell signed-out (401) and someone else's
 * (403) apart. Not under the `invitations` prefix: answering it navigates away.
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
      queryClient.setQueryData(myInvitationsQuery().queryKey, (invitations) =>
        invitations?.filter((invitation) => invitation.id !== invitationId),
      )
    },
    // On failure too: the invitation may have expired or been revoked. An accepted
    // Org shows in the Org switcher.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['invitations'] }),
        queryClient.invalidateQueries({ queryKey: orpc.org.list.queryKey() }),
      ]),
  })
}

/** A role's name, as the invite form and the invitations show it. */
export function roleLabel(role: string) {
  if (role === 'admin') return m.role_admin()
  if (role === 'staff') return m.role_staff()
  return role
}

export function formatExpiry(expiresAt: Date | string) {
  return new Date(expiresAt).toLocaleString(getLocale(), {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}
