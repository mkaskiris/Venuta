import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link, useHydrated, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { AuthCard } from '#/components/auth-card'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { authClient } from '#/lib/auth-client'
import { myInvitationsQuery, roleLabel } from '#/lib/invitations'
import { m } from '#/paraglide/messages'

/**
 * The page an invitation email links to. The plugin shows an invitation only to
 * a Person signed in with the invited address, and only while it is pending.
 */
export const Route = createFileRoute('/invitations/$id')({ component: InvitationPage })

function InvitationPage() {
  const { id } = Route.useParams()
  // In the browser only (no loader): authClient calls /api/auth from the page.
  const invitation = useQuery({
    queryKey: ['invitations', 'one', id],
    queryFn: () => authClient.organization.getInvitation({ query: { id } }),
    retry: false,
  })

  if (!invitation.data) return null
  const { data, error } = invitation.data
  if (data) {
    return (
      <AcceptInvitation
        id={id}
        org={data.organizationName}
        slug={data.organizationSlug}
        inviter={data.inviterEmail}
        role={data.role}
      />
    )
  }
  if (error.status === 401) return <SignedOut />
  if (error.status === 403) {
    return (
      <Refusal
        title={m.invitation_wrong_email_title()}
        description={m.invitation_wrong_email_description()}
      />
    )
  }
  return (
    <Refusal
      title={m.invitation_invalid_title()}
      description={m.invitation_invalid_description()}
    />
  )
}

function AcceptInvitation({
  id,
  org,
  slug,
  inviter,
  role,
}: {
  id: string
  org: string
  slug: string
  inviter: string
  role: string
}) {
  const hydrated = useHydrated()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [pending, setPending] = useState<'accept' | 'decline' | null>(null)
  const [failed, setFailed] = useState(false)

  async function answer(action: 'accept' | 'decline') {
    setPending(action)
    setFailed(false)
    const { error } =
      action === 'accept'
        ? await authClient.organization.acceptInvitation({ invitationId: id })
        : await authClient.organization.rejectInvitation({ invitationId: id })
    if (error) {
      setFailed(true)
      setPending(null)
      return
    }
    // So the home page doesn't show it from the cache while refetching. The Org
    // page's loader refetches the Org list.
    queryClient.removeQueries({ queryKey: myInvitationsQuery().queryKey })
    if (action === 'accept') await navigate({ to: '/$orgSlug', params: { orgSlug: slug } })
    else await navigate({ to: '/' })
  }

  return (
    <AuthCard
      title={m.invitation_title({ org })}
      description={m.invitation_description({ inviter, org, role: roleLabel(role) })}
    >
      <div className="space-y-4">
        {failed ? (
          <Alert variant="destructive">
            <AlertDescription>{m.invitation_invalid_description()}</AlertDescription>
          </Alert>
        ) : null}
        <div className="flex gap-2">
          <Button
            className="flex-1"
            disabled={!hydrated || pending !== null}
            onClick={() => answer('accept')}
          >
            {pending === 'accept' ? m.invitation_accepting() : m.invitation_accept()}
          </Button>
          <Button
            variant="outline"
            className="flex-1"
            disabled={!hydrated || pending !== null}
            onClick={() => answer('decline')}
          >
            {m.invitation_decline()}
          </Button>
        </div>
      </div>
    </AuthCard>
  )
}

function SignedOut() {
  return (
    <AuthCard
      title={m.invitation_signed_out_title()}
      description={m.invitation_signed_out_description()}
    >
      <div className="flex gap-2">
        <Button asChild className="flex-1">
          <Link to="/sign-in">{m.auth_sign_in()}</Link>
        </Button>
        <Button asChild variant="outline" className="flex-1">
          <Link to="/sign-up">{m.auth_sign_up()}</Link>
        </Button>
      </div>
    </AuthCard>
  )
}

function Refusal({ title, description }: { title: string; description: string }) {
  return (
    <AuthCard
      title={title}
      description={description}
      footer={
        <Link to="/" className="underline">
          {m.profile_back_home()}
        </Link>
      }
    />
  )
}
