import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { imageUrlLimits, orgNameLimits } from '@venuta/core/rules'
import { type AuthClientError, authClient, authErrorCode } from '#/auth/auth-client'
import { canEditOrg } from '#/auth/roles'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { invalidatePublishedEvents } from '#/modules/event/event.queries'
import { AuthForm, useAuthForm } from '#/modules/identity/auth-card'
import { loadMembership } from '#/modules/organization/org-guard'
import { PaymentAccountCard } from '#/modules/organization/payment-account'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/**
 * An owner or admin edits the Org's name and logo; the slug never changes.
 * Every Member sees the Org's Stripe account, which only the owner connects.
 */
export const Route = createFileRoute('/orgs/$orgSlug_/settings')({
  ssr: 'data-only',
  loader: async ({ context, location, params: { orgSlug } }) => {
    await loadMembership(context.queryClient, orgSlug, location)
  },
  component: OrgSettings,
})

function saveError(error: AuthClientError) {
  switch (authErrorCode(error)) {
    case 'INVALID_ORG_NAME':
      return m.org_name_invalid()
    case 'INVALID_ORG_LOGO':
      return m.org_logo_invalid()
    default:
      return m.auth_something_wrong()
  }
}

function OrgSettings() {
  const { orgSlug } = Route.useParams()
  const { data: org } = useSuspenseQuery({
    ...orpc.org.get.queryOptions({ input: { orgSlug } }),
    // The loader just fetched it.
    refetchOnMount: false,
  })

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 px-4 py-12">
      <h1 className="text-2xl font-semibold">{m.org_settings_title()}</h1>
      {canEditOrg(org.role) ? <OrgDetailsCard /> : null}
      <PaymentAccountCard orgSlug={orgSlug} role={org.role} />
      <Link to="/orgs/$orgSlug" params={{ orgSlug }} className="text-sm underline">
        {m.org_back()}
      </Link>
    </main>
  )
}

function OrgDetailsCard() {
  const { orgSlug } = Route.useParams()
  const { data: org } = useSuspenseQuery({
    ...orpc.org.get.queryOptions({ input: { orgSlug } }),
    refetchOnMount: false,
  })
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const form = useAuthForm(async (data) => {
    const { data: saved, error } = await authClient.organization.update({
      organizationId: org.id,
      // A blank logo clears it.
      data: { name: String(data.get('name')), logo: String(data.get('logo')).trim() || null },
    })
    if (error) return saveError(error)
    // Cache the saved Org before leaving: unmounting this page can cancel the Org
    // page loader's refetch of org.get, which then reverts to the cached value.
    queryClient.setQueryData(orpc.org.get.queryKey({ input: { orgSlug } }), {
      ...org,
      name: saved.name,
      logo: saved.logo ?? null,
    })
    queryClient.setQueryData(orpc.org.list.queryKey(), (orgs) =>
      orgs?.map((cached) => (cached.slug === orgSlug ? { ...cached, name: saved.name } : cached)),
    )
    void invalidatePublishedEvents(queryClient)
    await navigate({ to: '/orgs/$orgSlug', params: { orgSlug } })
    return null
  })

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>
          <h2 className="text-xl">{m.org_details_title()}</h2>
        </CardTitle>
        <CardDescription>{m.org_settings_description()}</CardDescription>
      </CardHeader>
      <CardContent>
        <AuthForm form={form} submitLabel={m.org_save()} pendingLabel={m.org_saving()}>
          <div className="space-y-2">
            <Label htmlFor="name">{m.org_name()}</Label>
            <Input
              id="name"
              name="name"
              defaultValue={org.name}
              autoComplete="organization"
              required
              maxLength={orgNameLimits.max}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="logo">{m.org_logo()}</Label>
            <Input
              id="logo"
              name="logo"
              type="url"
              defaultValue={org.logo ?? ''}
              maxLength={imageUrlLimits.max}
              aria-describedby="logo-hint"
            />
            <p id="logo-hint" className="text-sm text-muted-foreground">
              {m.org_logo_hint()}
            </p>
          </div>
        </AuthForm>
      </CardContent>
    </Card>
  )
}
