import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, notFound, useNavigate } from '@tanstack/react-router'
import { OrganizerPage, PageHeader } from '#/components/page-section'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Card, CardContent } from '#/components/ui/card'
import { isCode } from '#/lib/orpc-errors'
import { toSignIn } from '#/lib/redirect'
import { AuthCard } from '#/modules/identity/auth-card'
import { roleLabel } from '#/modules/organization/invitation.queries'
import { memberError, useLeaveOrg } from '#/modules/organization/member.queries'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/** An Org's home. The slug in the URL says which Org; the server checks membership. */
export const Route = createFileRoute('/orgs/$orgSlug')({
  ssr: 'data-only',
  loader: async ({ context, location, params: { orgSlug } }) => {
    try {
      await Promise.all([
        context.queryClient.fetchQuery(orpc.org.get.queryOptions({ input: { orgSlug } })),
        context.queryClient.fetchQuery(orpc.org.list.queryOptions()),
      ])
    } catch (error) {
      if (isCode(error, 'UNAUTHORIZED')) throw toSignIn(location)
      // An unknown slug and someone else's Org look the same.
      if (isCode(error, 'NOT_FOUND')) throw notFound()
      throw error
    }
  },
  component: OrgPage,
  notFoundComponent: OrgNotFound,
})

function OrgPage() {
  const { orgSlug } = Route.useParams()
  const { data: org } = useSuspenseQuery({
    ...orpc.org.get.queryOptions({ input: { orgSlug } }),
    // The loader just fetched it.
    refetchOnMount: false,
  })

  return (
    <OrganizerPage>
      <PageHeader title={org.name} />
      <Card size="compact">
        <CardContent className="space-y-4">
          <p>{m.org_role({ role: roleLabel(org.role) })}</p>
          <LeaveOrg organizationId={org.id} orgSlug={orgSlug} />
        </CardContent>
      </Card>
    </OrganizerPage>
  )
}

/** Any Member may leave, except the last owner, whom the plugin refuses. */
function LeaveOrg({ organizationId, orgSlug }: { organizationId: string; orgSlug: string }) {
  const navigate = useNavigate()
  const leave = useLeaveOrg(organizationId, orgSlug)

  return (
    <div className="space-y-3">
      {leave.error ? (
        <Alert variant="destructive">
          <AlertDescription>{memberError(leave.error)}</AlertDescription>
        </Alert>
      ) : null}
      <Button
        variant="outline"
        size="sm"
        disabled={leave.isPending}
        onClick={() => leave.mutate(undefined, { onSuccess: () => navigate({ to: '/' }) })}
      >
        {leave.isPending ? m.org_leaving() : m.org_leave()}
      </Button>
    </div>
  )
}

function OrgNotFound() {
  return (
    <AuthCard title={m.org_not_found_title()} description={m.org_not_found_description()}>
      <Button asChild size="lg">
        <Link to="/">{m.profile_back_home()}</Link>
      </Button>
    </AuthCard>
  )
}
