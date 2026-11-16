import { queryOptions } from '@tanstack/react-query'
import { authClient } from '#/lib/auth-client'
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
