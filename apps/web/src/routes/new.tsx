import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { orgNameLimits, orgSlugLimits, orgSlugPattern } from '@venuta/core/rules'
import { type AuthClientError, authClient, authErrorCode } from '#/auth/auth-client'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { isCode } from '#/lib/orpc-errors'
import { toSignIn } from '#/lib/redirect'
import { AuthCard, AuthForm, useAuthForm } from '#/modules/identity/auth-card'
import { SupportEmailField } from '#/modules/organization/org-contact'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/** Creates an Org; its creator becomes the owner Member. */
export const Route = createFileRoute('/new')({
  ssr: 'data-only',
  loader: async ({ context, location }) => {
    try {
      await context.queryClient.fetchQuery(orpc.me.queryOptions())
    } catch (error) {
      if (isCode(error, 'UNAUTHORIZED')) throw toSignIn(location)
      throw error
    }
  },
  component: NewOrg,
})

function createError(error: AuthClientError) {
  switch (authErrorCode(error)) {
    case 'INVALID_ORG_NAME':
      return m.org_name_invalid()
    case 'INVALID_ORG_SLUG':
      return m.org_slug_invalid()
    case 'ORGANIZATION_ALREADY_EXISTS':
      return m.org_slug_taken()
    case 'INVALID_ORG_SUPPORT_EMAIL':
      return m.org_support_email_invalid()
    default:
      return m.auth_something_wrong()
  }
}

function NewOrg() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: me } = useSuspenseQuery(orpc.me.queryOptions())
  const form = useAuthForm(async (data) => {
    const slug = String(data.get('slug'))
    const { error } = await authClient.organization.create({
      name: String(data.get('name')),
      slug,
      supportEmail: String(data.get('supportEmail')),
    })
    if (error) return createError(error)
    await queryClient.invalidateQueries({ queryKey: orpc.org.list.queryKey() })
    await navigate({ to: '/orgs/$orgSlug', params: { orgSlug: slug } })
    return null
  })

  return (
    <AuthCard title={m.org_new_title()} description={m.org_new_description()}>
      <AuthForm form={form} submitLabel={m.org_create()} pendingLabel={m.org_creating()}>
        <div className="space-y-2">
          <Label htmlFor="name">{m.org_name()}</Label>
          <Input
            id="name"
            name="name"
            autoComplete="organization"
            required
            maxLength={orgNameLimits.max}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="slug">{m.org_slug()}</Label>
          <Input
            id="slug"
            name="slug"
            required
            minLength={orgSlugLimits.min}
            maxLength={orgSlugLimits.max}
            pattern={orgSlugPattern}
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby="slug-hint"
          />
          <p id="slug-hint" className="text-sm text-muted-foreground">
            {m.org_slug_hint()}
          </p>
        </div>
        <SupportEmailField defaultValue={me.email} />
      </AuthForm>
    </AuthCard>
  )
}
