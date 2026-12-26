import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { orgContactLimits, orgNameLimits, orgSlugLimits, orgSlugPattern } from '@venuta/core/rules'
import { type AuthClientError, authClient, authErrorCode } from '#/auth/auth-client'
import { EmailField } from '#/components/email-field'
import { TextField } from '#/components/text-field'
import { isCode } from '#/lib/orpc-errors'
import { toSignIn } from '#/lib/redirect'
import { AuthCard, AuthForm, useAuthForm } from '#/modules/identity/auth-card'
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
        <TextField
          name="name"
          label={m.org_name()}
          size="lg"
          autoComplete="organization"
          required
          maxLength={orgNameLimits.max}
        />
        <TextField
          name="slug"
          label={m.org_slug()}
          hint={m.org_slug_hint()}
          size="lg"
          required
          minLength={orgSlugLimits.min}
          maxLength={orgSlugLimits.max}
          pattern={orgSlugPattern}
          autoCapitalize="none"
          spellCheck={false}
        />
        <EmailField
          name="supportEmail"
          label={m.org_support_email()}
          hint={m.org_support_email_hint()}
          size="lg"
          autoComplete="email"
          required
          defaultValue={me.email}
          maxLength={orgContactLimits.supportEmailMax}
        />
      </AuthForm>
    </AuthCard>
  )
}
