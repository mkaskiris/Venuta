import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  type AuthClientError,
  type AuthErrorCode,
  authClient,
  authErrorCode,
} from '#/auth/auth-client'
import type { MemberRole } from '#/auth/roles'
import { paging } from '#/lib/paging'
import { eventsYouRunQuery, invalidatePublishedEvents } from '#/modules/event/event.queries'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

// Members are changed through the organization plugin's endpoints (authClient),
// which hold the permission and last-owner rules, and read through oRPC.

/** The Org's Members, for its owners and admins. */
export function orgMembersQuery(orgSlug: string) {
  return orpc.member.listOfOrg.infiniteOptions({
    input: (cursor: string | undefined) => ({ orgSlug, cursor }),
    ...paging,
  })
}

/** A plugin call's refusal, thrown so a mutation's error keeps the plugin's code. */
class AuthClientFailure extends Error {
  constructor(readonly code: AuthErrorCode | undefined) {
    super(code ?? 'Auth client call failed')
  }
}

function orThrow({ error }: { error: AuthClientError | null }) {
  if (error) throw new AuthClientFailure(authErrorCode(error))
}

/** What a failed role change, removal or leave says to the person. */
export function memberError(error: Error) {
  switch (error instanceof AuthClientFailure ? error.code : undefined) {
    case 'YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER':
    case 'YOU_CANNOT_LEAVE_THE_ORGANIZATION_WITHOUT_AN_OWNER':
      return m.members_last_owner()
    case 'YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_MEMBER':
    case 'YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_MEMBER':
      return m.members_not_allowed()
    default:
      return m.auth_something_wrong()
  }
}

/** An owner or admin changes a Member's role or removes them. */
export function useManageMember(organizationId: string, orgSlug: string) {
  const queryClient = useQueryClient()
  // On failure too: the list may be stale, e.g. the Member already left.
  const onSettled = () =>
    queryClient.invalidateQueries({ queryKey: orgMembersQuery(orgSlug).queryKey })
  const changeRole = useMutation({
    mutationFn: async ({ memberId, role }: { memberId: string; role: MemberRole }) =>
      orThrow(
        await authClient.organization.updateMemberRole({
          memberId,
          role,
          organizationId,
        }),
      ),
    onSettled,
  })
  const remove = useMutation({
    mutationFn: async (memberId: string) =>
      orThrow(
        await authClient.organization.removeMember({ memberIdOrEmail: memberId, organizationId }),
      ),
    onSettled,
  })
  return { changeRole, remove }
}

/** The signed-in Member leaves the Org. */
export function useLeaveOrg(organizationId: string, orgSlug: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async () => orThrow(await authClient.organization.leave({ organizationId })),
    // Drop it from the Org switcher now, so the next page doesn't show it while refetching.
    onSuccess: () => {
      queryClient.setQueryData(orpc.org.list.queryKey(), (orgs) =>
        orgs?.filter((org) => org.slug !== orgSlug),
      )
      // Every page under the Org loads org.get first, so a stale one sends a return
      // visit to not-found. No refetch: this page is still showing it.
      void queryClient.invalidateQueries({
        queryKey: orpc.org.get.queryKey({ input: { orgSlug } }),
        refetchType: 'none',
      })
      void queryClient.invalidateQueries({ queryKey: eventsYouRunQuery().queryKey })
      void invalidatePublishedEvents(queryClient)
    },
  })
}
