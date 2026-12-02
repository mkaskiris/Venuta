import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { AuthCard } from '#/modules/identity/auth-card'
import {
  invitationQuery,
  roleLabel,
  useAnswerInvitation,
} from '#/modules/organization/invitation.queries'
import { m } from '#/paraglide/messages'

/**
 * The page an invitation email links to. The plugin shows an invitation only to
 * a Person signed in with the invited address, and only while it is pending.
 */
export const Route = createFileRoute('/invitations/$id')({
  ssr: 'data-only',
  loader: async ({ context, params: { id } }) => {
    await context.queryClient.fetchQuery(invitationQuery(id))
  },
  component: InvitationPage,
})

function InvitationPage() {
  const { id } = Route.useParams()
  const { data: invitation } = useSuspenseQuery({
    ...invitationQuery(id),
    // The loader just fetched it.
    refetchOnMount: false,
  })

  if (invitation.state === 'open') {
    return (
      <AcceptInvitation
        id={id}
        org={invitation.orgName}
        slug={invitation.orgSlug}
        inviter={invitation.inviterEmail}
        role={invitation.role}
      />
    )
  }
  if (invitation.state === 'signedOut') return <SignedOut />
  if (invitation.state === 'someoneElse') {
    return (
      <Refusal
        title={m.invitation_wrong_email_title()}
        description={m.invitation_wrong_email_description()}
      />
    )
  }
  return (
    <Refusal title={m.invitation_invalid_title()} description={m.invitation_invalid_description()}>
      <p className="text-sm text-muted-foreground">
        {m.invitation_invalid_home_hint()}{' '}
        <Link to="/" className="underline">
          {m.invitation_invalid_home_link()}
        </Link>
      </p>
    </Refusal>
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
  const navigate = useNavigate()
  const answer = useAnswerInvitation()
  // Still busy after success, until the navigation lands.
  const busy = answer.isPending || answer.isSuccess
  const accepting = busy && answer.variables.answer === 'accept'

  function accept() {
    answer.mutate(
      { invitationId: id, answer: 'accept' },
      { onSuccess: () => navigate({ to: '/orgs/$orgSlug', params: { orgSlug: slug } }) },
    )
  }

  function decline() {
    answer.mutate(
      { invitationId: id, answer: 'decline' },
      { onSuccess: () => navigate({ to: '/' }) },
    )
  }

  return (
    <AuthCard
      title={m.invitation_title({ org })}
      description={m.invitation_description({ inviter, org, role: roleLabel(role) })}
    >
      <div className="space-y-4">
        {answer.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{m.invitation_invalid_description()}</AlertDescription>
          </Alert>
        ) : null}
        <div className="flex gap-2">
          <Button className="flex-1" disabled={busy} onClick={accept}>
            {accepting ? m.invitation_accepting() : m.invitation_accept()}
          </Button>
          <Button variant="outline" className="flex-1" disabled={busy} onClick={decline}>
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

function Refusal({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children?: ReactNode
}) {
  return (
    <AuthCard
      title={title}
      description={description}
      footer={
        <Link to="/" className="underline">
          {m.profile_back_home()}
        </Link>
      }
    >
      {children}
    </AuthCard>
  )
}
