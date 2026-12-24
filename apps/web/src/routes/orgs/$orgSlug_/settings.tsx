import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { orgNameLimits } from '@venuta/core/rules'
import { useState } from 'react'
import { type AuthClientError, authClient, authErrorCode } from '#/auth/auth-client'
import { canEditOrg, canEditOrgContact } from '#/auth/roles'
import { ImagePicker } from '#/components/image-picker'
import { PageHeader, PageSection } from '#/components/page-section'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { changedFields } from '#/lib/changed-fields'
import { restartFetch } from '#/lib/restart-fetch'
import { invalidatePublishedEvents } from '#/modules/event/event.queries'
import { AuthForm, useAuthForm } from '#/modules/identity/auth-card'
import {
  OrgContactSection,
  SupportEmailField,
  TermsUrlField,
} from '#/modules/organization/org-contact'
import { loadMembership } from '#/modules/organization/org-guard'
import { OrgLogo } from '#/modules/organization/org-logo'
import { PaymentAccountSection } from '#/modules/organization/payment-account'
import { client, orpc } from '#/orpc/client'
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
      {canEditOrg(org.role) ? (
        <OrgDetailsSection key={org.id} org={org} orgSlug={orgSlug} />
      ) : org.logoUrl ? (
        <PageSection title={m.org_logo()}>
          <OrgLogo org={org} size="xl" />
        </PageSection>
      ) : null}
      {canEditOrgContact(org.role) ? null : <OrgContactSection org={org} />}
      <PaymentAccountSection orgSlug={orgSlug} role={org.role} />
      <Link to="/orgs/$orgSlug" params={{ orgSlug }} className="mt-8 inline-block text-sm">
        {m.org_back()}
      </Link>
    </main>
  )
}

function OrgDetailsSection({ org, orgSlug }: { org: Org; orgSlug: string }) {
  // A background refetch changes `org` but not the inputs.
  const [loaded] = useState(org)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const editsContact = canEditOrgContact(org.role)
  const orgKey = orpc.org.get.queryKey({ input: { orgSlug } })

  async function saveLogo(file: File | null) {
    const { logoUrl } = await client.org.setLogo({ orgSlug, file })
    queryClient.setQueryData(orgKey, (current) => current && { ...current, logoUrl })
    restartFetch(queryClient, orgKey)
    void invalidatePublishedEvents(queryClient)
  }

  const form = useAuthForm(async (data) => {
    const changes = changedFields(data, {
      name: loaded.name,
      supportEmail: loaded.supportEmail,
      termsUrl: loaded.termsUrl,
    })
    // Better Auth fails an update that sets nothing.
    if (Object.keys(changes).length === 0) {
      await navigate({ to: '/orgs/$orgSlug', params: { orgSlug } })
      return null
    }
    const { data: saved, error } = await authClient.organization.update({
      organizationId: org.id,
      data: changes,
    })
    if (error) return saveError(error)
    // Cache the saved Org before leaving: unmounting this page can cancel the Org
    // page loader's refetch of org.get, which then reverts to the cached value.
    queryClient.setQueryData(
      orgKey,
      (current) =>
        current && {
          ...current,
          name: saved.name,
          supportEmail: saved.supportEmail,
          termsUrl: saved.termsUrl ?? null,
        },
    )
    restartFetch(queryClient, orgKey)
    queryClient.setQueryData(orpc.org.list.queryKey(), (orgs) =>
      orgs?.map((cached) => (cached.slug === orgSlug ? { ...cached, name: saved.name } : cached)),
    )
    void invalidatePublishedEvents(queryClient)
    await navigate({ to: '/orgs/$orgSlug', params: { orgSlug } })
    return null
  })

  return (
    <PageSection title={m.org_details_title()} description={m.org_settings_description()}>
      <div className="grid max-w-md gap-6">
        <ImagePicker
          label={m.org_logo()}
          preview={<OrgLogo org={org} size="xl" />}
          hasImage={org.logoUrl !== null}
          ratio="1:1"
          outputWidth={1024}
          save={saveLogo}
        />
        <AuthForm
          form={form}
          size="default"
          submitLabel={m.org_save()}
          pendingLabel={m.org_saving()}
        >
          <div className="space-y-2">
            <Label htmlFor="name">{m.org_name()}</Label>
            <Input
              id="name"
              name="name"
              defaultValue={loaded.name}
              autoComplete="organization"
              required
              maxLength={orgNameLimits.max}
            />
          </div>
          {editsContact ? (
            <>
              <SupportEmailField defaultValue={loaded.supportEmail} />
              <TermsUrlField defaultValue={loaded.termsUrl} />
            </>
          ) : null}
        </AuthForm>
      </div>
    </PageSection>
  )
}
