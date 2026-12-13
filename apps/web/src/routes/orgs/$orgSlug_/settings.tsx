import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { imageUrlLimits, orgNameLimits } from '@venuta/core/rules'
import { type AuthClientError, authClient, authErrorCode } from '#/auth/auth-client'
import { canEditOrg, canEditOrgContact } from '#/auth/roles'
import { PageHeader, PageSection } from '#/components/page-section'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { invalidatePublishedEvents } from '#/modules/event/event.queries'
import { AuthForm, useAuthForm } from '#/modules/identity/auth-card'
import {
  OrgContactSection,
  SupportEmailField,
  TermsUrlField,
} from '#/modules/organization/org-contact'
import { loadMembership } from '#/modules/organization/org-guard'
import { PaymentAccountSection } from '#/modules/organization/payment-account'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/**
 * An owner or admin edits the Org's name and logo; the slug never changes. Only
 * the owner edits its support contact, which every Member sees.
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
    case 'INVALID_ORG_SUPPORT_EMAIL':
      return m.org_support_email_invalid()
    case 'INVALID_ORG_TERMS_URL':
      return m.org_terms_url_invalid()
    default:
      return m.auth_something_wrong()
  }
}

type Org = ReturnType<typeof useOrg>

function useOrg(orgSlug: string) {
  return useSuspenseQuery({
    ...orpc.org.get.queryOptions({ input: { orgSlug } }),
    // The loader just fetched it.
    refetchOnMount: false,
  }).data
}

function OrgSettings() {
  const { orgSlug } = Route.useParams()
  const org = useOrg(orgSlug)

  return (
    <main className="mx-auto max-w-2xl px-5 py-10 sm:px-8">
      <PageHeader title={m.org_settings_title()} description={org.name} />
      {canEditOrg(org.role) ? <OrgDetailsSection org={org} orgSlug={orgSlug} /> : null}
      {canEditOrgContact(org.role) ? null : <OrgContactSection org={org} />}
      <PaymentAccountSection orgSlug={orgSlug} role={org.role} />
      <Link to="/orgs/$orgSlug" params={{ orgSlug }} className="mt-8 inline-block text-sm">
        {m.org_back()}
      </Link>
    </main>
  )
}

function OrgDetailsSection({ org, orgSlug }: { org: Org; orgSlug: string }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const editsContact = canEditOrgContact(org.role)
  const form = useAuthForm(async (data) => {
    const { data: saved, error } = await authClient.organization.update({
      organizationId: org.id,
      data: {
        name: String(data.get('name')),
        // A blank logo or terms URL clears it.
        logo: String(data.get('logo')).trim() || null,
        ...(editsContact && {
          supportEmail: String(data.get('supportEmail')),
          termsUrl: String(data.get('termsUrl')),
        }),
      },
    })
    if (error) return saveError(error)
    // Cache the saved Org before leaving: unmounting this page can cancel the Org
    // page loader's refetch of org.get, which then reverts to the cached value.
    queryClient.setQueryData(orpc.org.get.queryKey({ input: { orgSlug } }), {
      ...org,
      name: saved.name,
      logo: saved.logo ?? null,
      supportEmail: saved.supportEmail,
      termsUrl: saved.termsUrl ?? null,
    })
    queryClient.setQueryData(orpc.org.list.queryKey(), (orgs) =>
      orgs?.map((cached) => (cached.slug === orgSlug ? { ...cached, name: saved.name } : cached)),
    )
    void invalidatePublishedEvents(queryClient)
    await navigate({ to: '/orgs/$orgSlug', params: { orgSlug } })
    return null
  })

  return (
    <PageSection title={m.org_details_title()} description={m.org_settings_description()}>
      <div className="max-w-md">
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
          {editsContact ? (
            <>
              <SupportEmailField defaultValue={org.supportEmail} />
              <TermsUrlField defaultValue={org.termsUrl} />
            </>
          ) : null}
        </AuthForm>
      </div>
    </PageSection>
  )
}
