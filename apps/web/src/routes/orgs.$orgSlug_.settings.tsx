import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router'
import { imageUrlLimits, orgNameLimits } from '@venuta/core'
import { AuthCard, AuthForm, useAuthForm } from '#/components/auth-card'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { type AuthClientError, authClient, authErrorCode } from '#/lib/auth-client'
import { canEditOrg } from '#/lib/org-roles'
import { isCode } from '#/lib/orpc-errors'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/** An owner or admin edits the Org's name and logo. The slug never changes. */
export const Route = createFileRoute('/orgs/$orgSlug_/settings')({
  loader: async ({ context, params: { orgSlug } }) => {
    const org = await context.queryClient
      .fetchQuery(orpc.org.get.queryOptions({ input: { orgSlug } }))
      .catch((error) => {
        if (isCode(error, 'UNAUTHORIZED')) throw redirect({ to: '/sign-in' })
        // The Org page shows the same not-found for an unknown slug and someone else's Org.
        if (isCode(error, 'NOT_FOUND'))
          throw redirect({ to: '/orgs/$orgSlug', params: { orgSlug } })
        throw error
      })
    if (!canEditOrg(org.role)) throw redirect({ to: '/orgs/$orgSlug', params: { orgSlug } })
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
    await navigate({ to: '/orgs/$orgSlug', params: { orgSlug } })
    return null
  })

  return (
    <AuthCard
      title={m.org_settings_title()}
      description={m.org_settings_description()}
      footer={
        <Link to="/orgs/$orgSlug" params={{ orgSlug }} className="underline">
          {m.org_back()}
        </Link>
      }
    >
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
    </AuthCard>
  )
}
