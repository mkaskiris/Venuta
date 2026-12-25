import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query'
import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { Mail, UserMinus } from 'lucide-react'
import { type ReactNode, useCallback, useRef, useState } from 'react'
import { type AuthClientError, authClient, authErrorCode } from '#/auth/auth-client'
import { assignableRoles, canInvite, invitableRoles } from '#/auth/roles'
import { EmailField } from '#/components/email-field'
import { CardLoadMore } from '#/components/load-more'
import { OrganizerPage, PageHeader, SideColumn } from '#/components/page-section'
import { Field } from '#/components/text-field'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardHeader, CardRow, CardRows, CardTitle } from '#/components/ui/card'
import { Menu, MenuItem } from '#/components/ui/menu'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import { AuthForm, useAuthForm } from '#/modules/identity/auth-card'
import { PersonAvatar } from '#/modules/identity/person-avatar'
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
    <OrganizerPage>
      <PageHeader title={m.members_title()} description={m.members_description()} />
      <SideColumn side={<InviteForm organizationId={org.id} orgSlug={orgSlug} />}>
        <MemberList
          organizationId={org.id}
          orgSlug={orgSlug}
          viewerRole={org.role}
          viewerId={me.id}
        />
        <PendingInvitations orgSlug={orgSlug} />
      </SideColumn>
      <Link to="/orgs/$orgSlug" params={{ orgSlug }} className="block text-sm underline">
        {m.org_back()}
      </Link>
    </OrganizerPage>
  )
}

/** Moves the focus to the list's `title` when the row that holds it goes. */
function useKeepFocus() {
  const title = useRef<HTMLDivElement>(null)
  const keepFocus = useCallback(
    (row: HTMLLIElement) => () => {
      if (row.contains(document.activeElement)) title.current?.focus({ preventScroll: true })
    },
    [],
  )
  return { title, keepFocus }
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
  const { title, keepFocus } = useKeepFocus()

  return (
    <Card size="compact">
      <CardHeader>
        <CardTitle as="h2" ref={title} tabIndex={-1} className="outline-none">
          {m.members_list_title()}
        </CardTitle>
      </CardHeader>
      {members.isError ? <CardAlert>{m.auth_something_wrong()}</CardAlert> : null}
      {failed ? <CardAlert>{memberError(failed)}</CardAlert> : null}
      {items?.length ? (
        <CardRows>
          {items.map((member) => {
            // Shown only where the plugin would allow it; the plugin still decides.
            // Leave is how you remove yourself; another owner demotes an owner.
            const roles =
              member.personId === viewerId ? [] : assignableRoles(viewerRole, member.role)
            return (
              <li key={member.id} ref={keepFocus}>
                <CardRow>
                  {/* The list has no photos. */}
                  <PersonAvatar person={{ name: member.name, photoUrl: null }} size="sm" />
                  <RowText title={member.name} detail={member.email}>
                    {roles.length ? (
                      <div className="flex items-center gap-2">
                        <NativeSelect
                          size="sm"
                          value={member.role}
                          // `disabled` would drop the focus.
                          aria-disabled={disabled}
                          aria-label={m.members_role_label({ name: member.name })}
                          onChange={(event) => {
                            if (disabled) return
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
                        <Menu label={m.menu_label({ name: member.name })}>
                          <MenuItem
                            variant="destructive"
                            disabled={disabled}
                            onSelect={() => {
                              changeRole.reset()
                              remove.mutate(member.id)
                            }}
                          >
                            <UserMinus aria-hidden />
                            {m.members_remove()}
                          </MenuItem>
                        </Menu>
                      </div>
                    ) : (
                      <span className="text-sm text-muted-foreground">
                        {roleLabel(member.role)}
                      </span>
                    )}
                  </RowText>
                </CardRow>
              </li>
            )
          })}
        </CardRows>
      ) : null}
      <CardLoadMore query={members} />
    </Card>
  )
}

/** Who a row is about, with its actions beside them, or below where there is no room. */
function RowText({
  title,
  detail,
  children,
}: {
  title: string
  detail: string
  children: ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1 basis-44 wrap-anywhere">
        <p className="font-semibold">{title}</p>
        <p className="text-sm text-muted-foreground">{detail}</p>
      </div>
      {children}
    </div>
  )
}

function CardAlert({ children }: { children: string }) {
  return (
    <CardContent>
      <Alert variant="destructive">
        <AlertDescription>{children}</AlertDescription>
      </Alert>
    </CardContent>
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
    <Card size="compact">
      <CardHeader>
        <CardTitle as="h2">{m.members_invite_title()}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <AuthForm
          key={formKey}
          form={form}
          size="default"
          submitLabel={m.members_invite()}
          pendingLabel={m.members_inviting()}
        >
          <EmailField name="email" label={m.members_email()} autoComplete="off" required />
          <Field name="role" label={m.members_role()}>
            {(control) => (
              <NativeSelect {...control} fullWidth defaultValue="staff">
                {invitableRoles.map((role) => (
                  <NativeSelectOption key={role} value={role}>
                    {roleLabel(role)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            )}
          </Field>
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
  const { title, keepFocus } = useKeepFocus()

  return (
    <Card size="compact">
      <CardHeader>
        <CardTitle as="h2" ref={title} tabIndex={-1} className="outline-none">
          {m.members_pending_title()}
        </CardTitle>
      </CardHeader>
      {invitations.isError || revoke.isError ? (
        <CardAlert>{m.auth_something_wrong()}</CardAlert>
      ) : null}
      {items &&
        (items.length ? (
          <CardRows>
            {items.map((invitation) => (
              <li key={invitation.id} ref={keepFocus}>
                <CardRow>
                  <span className="grid size-8 shrink-0 place-items-center rounded-md bg-secondary text-secondary-foreground">
                    <Mail aria-hidden className="size-4" />
                  </span>
                  <RowText
                    title={invitation.email}
                    detail={m.members_pending_detail({
                      role: roleLabel(invitation.role),
                      expires: formatExpiry(invitation.expiresAt),
                    })}
                  >
                    <Button
                      variant="outline"
                      size="sm"
                      // `disabled` would drop the focus.
                      aria-disabled={revoke.isPending}
                      onClick={() => {
                        if (!revoke.isPending) revoke.mutate(invitation.id)
                      }}
                      aria-label={m.members_revoke_label({ email: invitation.email })}
                    >
                      {m.members_revoke()}
                    </Button>
                  </RowText>
                </CardRow>
              </li>
            ))}
          </CardRows>
        ) : (
          <CardContent className="text-muted-foreground">{m.members_pending_empty()}</CardContent>
        ))}
      <CardLoadMore query={invitations} />
    </Card>
  )
}
