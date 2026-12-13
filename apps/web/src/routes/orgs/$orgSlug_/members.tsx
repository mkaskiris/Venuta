import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query'
import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { useState } from 'react'
import { type AuthClientError, authClient, authErrorCode } from '#/auth/auth-client'
import { assignableRoles, canInvite, invitableRoles } from '#/auth/roles'
import { LoadMore } from '#/components/load-more'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '#/components/ui/card'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import { AuthForm, useAuthForm } from '#/modules/identity/auth-card'
import {
  formatExpiry,
  orgInvitationsQuery,
  roleLabel,
} from '#/modules/organization/invitation.queries'
import {
  memberError,
  orgMembersQuery,
  useManageMember,
} from '#/modules/organization/member.queries'
import { loadMembership } from '#/modules/organization/org-guard'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/**
 * An owner or admin sees the Org's Members, changes their roles and removes
 * them, invites Members, and sees and revokes the pending invitations.
 */
export const Route = createFileRoute('/orgs/$orgSlug_/members')({
  ssr: 'data-only',
  loader: async ({ context, location, params: { orgSlug } }) => {
    const org = await loadMembership(context.queryClient, orgSlug, location)
    if (!canInvite(org.role)) throw redirect({ to: '/orgs/$orgSlug', params: { orgSlug } })
    await Promise.all([
      context.queryClient.ensureQueryData(orpc.me.queryOptions()),
      context.queryClient.prefetchInfiniteQuery(orgInvitationsQuery(orgSlug)),
    ])
  },
  component: OrgMembers,
})

function OrgMembers() {
  const { orgSlug } = Route.useParams()
  const { data: org } = useSuspenseQuery({
    ...orpc.org.get.queryOptions({ input: { orgSlug } }),
    // The loader just fetched it.
    refetchOnMount: false,
  })

  const { data: me } = useSuspenseQuery(orpc.me.queryOptions())

  return (
    <main className="mx-auto max-w-2xl space-y-6 p-8">
      <header className="space-y-1">
        <h1 className="text-3xl font-bold">{m.members_title()}</h1>
        <p className="text-muted-foreground">{m.members_description()}</p>
      </header>
      <MemberList
        organizationId={org.id}
        orgSlug={orgSlug}
        viewerRole={org.role}
        viewerId={me.id}
      />
      <InviteForm organizationId={org.id} orgSlug={orgSlug} />
      <PendingInvitations orgSlug={orgSlug} />
      <Link to="/orgs/$orgSlug" params={{ orgSlug }} className="block text-sm underline">
        {m.org_back()}
      </Link>
    </main>
  )
}

function MemberList({
  organizationId,
  orgSlug,
  viewerRole,
  viewerId,
}: {
  organizationId: string
  orgSlug: string
  viewerRole: string
  viewerId: string
}) {
  const members = useInfiniteQuery(orgMembersQuery(orgSlug))
  const { changeRole, remove } = useManageMember(organizationId, orgSlug)
  const failed = changeRole.error ?? remove.error
  const disabled = changeRole.isPending || remove.isPending
  const items = members.data?.pages.flatMap((page) => page.items)

  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">{m.members_list_title()}</h2>
      {members.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{m.auth_something_wrong()}</AlertDescription>
        </Alert>
      ) : null}
      {failed ? (
        <Alert variant="destructive">
          <AlertDescription>{memberError(failed)}</AlertDescription>
        </Alert>
      ) : null}
      {items?.length ? (
        <ul className="divide-y rounded-md border">
          {items.map((member) => {
            // Shown only where the plugin would allow it; the plugin still decides.
            // Leave is how you remove yourself; another owner demotes an owner.
            const roles =
              member.personId === viewerId ? [] : assignableRoles(viewerRole, member.role)
            return (
              <li
                key={member.id}
                className="flex flex-wrap items-center justify-between gap-3 p-3 wrap-anywhere"
              >
                <span className="text-sm">
                  {m.members_item({ name: member.name, email: member.email })}
                </span>
                {roles.length ? (
                  <div className="flex items-center gap-2">
                    <NativeSelect
                      size="sm"
                      value={member.role}
                      disabled={disabled}
                      aria-label={m.members_role_label({ name: member.name })}
                      onChange={(event) => {
                        const role = roles.find((option) => option === event.target.value)
                        if (!role) return
                        remove.reset()
                        changeRole.mutate({ memberId: member.id, role })
                      }}
                    >
                      {roles.map((role) => (
                        <NativeSelectOption key={role} value={role}>
                          {roleLabel(role)}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={disabled}
                      onClick={() => {
                        changeRole.reset()
                        remove.mutate(member.id)
                      }}
                      aria-label={m.members_remove_label({ name: member.name })}
                    >
                      {m.members_remove()}
                    </Button>
                  </div>
                ) : (
                  <span className="text-sm text-muted-foreground">{roleLabel(member.role)}</span>
                )}
              </li>
            )
          })}
        </ul>
      ) : null}
      <LoadMore query={members} />
    </section>
  )
}

function inviteError(error: AuthClientError) {
  switch (authErrorCode(error)) {
    case 'USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION':
      return m.members_already_member()
    default:
      return m.auth_something_wrong()
  }
}

function InviteForm({ organizationId, orgSlug }: { organizationId: string; orgSlug: string }) {
  const queryClient = useQueryClient()
  const [invited, setInvited] = useState<string | null>(null)
  // A new key clears the form after each invitation.
  const [formKey, setFormKey] = useState(0)
  const form = useAuthForm(async (data) => {
    setInvited(null)
    const email = String(data.get('email'))
    const { error } = await authClient.organization.inviteMember({
      email,
      role: String(data.get('role')) as (typeof invitableRoles)[number],
      organizationId,
    })
    if (error) return inviteError(error)
    void queryClient.invalidateQueries({ queryKey: orgInvitationsQuery(orgSlug).queryKey })
    setInvited(email)
    setFormKey((key) => key + 1)
    return null
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{m.members_invite_title()}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <AuthForm
          key={formKey}
          form={form}
          submitLabel={m.members_invite()}
          pendingLabel={m.members_inviting()}
        >
          <div className="space-y-2">
            <Label htmlFor="email">{m.members_email()}</Label>
            <Input id="email" name="email" type="email" autoComplete="off" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="role">{m.members_role()}</Label>
            <NativeSelect id="role" name="role" defaultValue="staff">
              {invitableRoles.map((role) => (
                <NativeSelectOption key={role} value={role}>
                  {roleLabel(role)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        </AuthForm>
        {invited ? (
          <output className="block text-sm text-muted-foreground">
            {m.members_invited({ email: invited })}
          </output>
        ) : null}
      </CardContent>
    </Card>
  )
}

function PendingInvitations({ orgSlug }: { orgSlug: string }) {
  const queryClient = useQueryClient()
  const query = orgInvitationsQuery(orgSlug)
  const invitations = useInfiniteQuery(query)
  const revoke = useMutation({
    mutationFn: async (invitationId: string) => {
      const { error } = await authClient.organization.cancelInvitation({ invitationId })
      if (error) throw error
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.queryKey }),
  })
  const items = invitations.data?.pages.flatMap((page) => page.items)

  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">{m.members_pending_title()}</h2>
      {invitations.isError || revoke.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{m.auth_something_wrong()}</AlertDescription>
        </Alert>
      ) : null}
      {items &&
        (items.length ? (
          <ul className="divide-y rounded-md border">
            {items.map((invitation) => (
              <li
                key={invitation.id}
                className="flex flex-wrap items-center justify-between gap-3 p-3 wrap-anywhere"
              >
                <span className="text-sm">
                  {m.members_pending_item({
                    email: invitation.email,
                    role: roleLabel(invitation.role),
                    expires: formatExpiry(invitation.expiresAt),
                  })}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={revoke.isPending}
                  onClick={() => revoke.mutate(invitation.id)}
                  aria-label={m.members_revoke_label({ email: invitation.email })}
                >
                  {m.members_revoke()}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{m.members_pending_empty()}</p>
        ))}
      <LoadMore query={invitations} />
    </section>
  )
}
