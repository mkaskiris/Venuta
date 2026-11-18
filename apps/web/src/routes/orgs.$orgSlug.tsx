import { useSuspenseQuery } from '@tanstack/react-query'
import {
  createFileRoute,
  Link,
  notFound,
  redirect,
  useHydrated,
  useNavigate,
} from '@tanstack/react-router'
import { OrgSwitcher } from '#/components/org-switcher'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { roleLabel } from '#/lib/invitations'
import { memberError, useLeaveOrg } from '#/lib/members'
import { canEditOrg, canInvite } from '#/lib/org-roles'
import { isCode } from '#/lib/orpc-errors'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/** An Org's home. The slug in the URL says which Org; the server checks membership. */
export const Route = createFileRoute('/orgs/$orgSlug')({
  loader: async ({ context, params: { orgSlug } }) => {
    try {
      await Promise.all([
        context.queryClient.fetchQuery(orpc.org.get.queryOptions({ input: { orgSlug } })),
        context.queryClient.fetchQuery(orpc.org.list.queryOptions()),
      ])
    } catch (error) {
      if (isCode(error, 'UNAUTHORIZED')) throw redirect({ to: '/sign-in' })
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
    <main className="mx-auto grid max-w-4xl gap-8 p-8 sm:grid-cols-[12rem_1fr]">
      <aside className="space-y-4">
        <OrgSwitcher />
        <Link to="/new" className="block text-sm underline">
          {m.org_new_link()}
        </Link>
      </aside>
      <section className="space-y-2">
        <h1 className="text-3xl font-bold">{org.name}</h1>
        <p className="text-muted-foreground">{m.org_role({ role: roleLabel(org.role) })}</p>
        <Link to="/orgs/$orgSlug/events" params={{ orgSlug }} className="block text-sm underline">
          {m.org_events_link()}
        </Link>
        {canEditOrg(org.role) ? (
          <Link
            to="/orgs/$orgSlug/settings"
            params={{ orgSlug }}
            className="block text-sm underline"
          >
            {m.org_settings_link()}
          </Link>
        ) : null}
        {canInvite(org.role) ? (
          <Link
            to="/orgs/$orgSlug/members"
            params={{ orgSlug }}
            className="block text-sm underline"
          >
            {m.org_members_link()}
          </Link>
        ) : null}
        <LeaveOrg organizationId={org.id} orgSlug={orgSlug} />
      </section>
    </main>
  )
}

/** Any Member may leave, except the last owner, whom the plugin refuses. */
function LeaveOrg({ organizationId, orgSlug }: { organizationId: string; orgSlug: string }) {
  const navigate = useNavigate()
  const leave = useLeaveOrg(organizationId, orgSlug)
  // The page is server-rendered, so a click before hydration would do nothing.
  const hydrated = useHydrated()

  return (
    <div className="space-y-2 pt-4">
      {leave.error ? (
        <Alert variant="destructive">
          <AlertDescription>{memberError(leave.error)}</AlertDescription>
        </Alert>
      ) : null}
      <Button
        variant="outline"
        size="sm"
        disabled={!hydrated || leave.isPending}
        onClick={() => leave.mutate(undefined, { onSuccess: () => navigate({ to: '/' }) })}
      >
        {leave.isPending ? m.org_leaving() : m.org_leave()}
      </Button>
    </div>
  )
}

function OrgNotFound() {
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-8">
      <h1 className="text-2xl font-bold">{m.org_not_found_title()}</h1>
      <p className="text-muted-foreground">{m.org_not_found_description()}</p>
      <Link to="/" className="underline">
        {m.profile_back_home()}
      </Link>
    </main>
  )
}
