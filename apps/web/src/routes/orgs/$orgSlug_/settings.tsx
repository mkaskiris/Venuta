import { useForm } from '@tanstack/react-form'
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import {
  orgContactLimits,
  orgName,
  orgNameLimits,
  orgSupportEmail,
  orgTermsUrl,
} from '@venuta/core/rules'
import { useState } from 'react'
import { z } from 'zod'
import { type AuthClientError, authClient, authErrorCode } from '#/auth/auth-client'
import { canEditOrg, canEditOrgContact } from '#/auth/roles'
import { CheckedForm } from '#/components/checked-form'
import { ImagePicker } from '#/components/image-picker'
import { OrganizerPage, PageHeader, SideColumn } from '#/components/page-section'
import { TextField } from '#/components/text-field'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import { changedFields } from '#/lib/changed-fields'
import { textFieldProps } from '#/lib/form-field'
import { blankOr, checkedBy, issuesByField } from '#/lib/form-issues'
import { restartFetch } from '#/lib/restart-fetch'
import { invalidatePublishedEvents } from '#/modules/event/event.queries'
import { OrgContactSection } from '#/modules/organization/org-contact'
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
    <OrganizerPage>
      <PageHeader title={m.org_settings_title()} description={org.name} />
      <SideColumn side={<PaymentAccountSection orgSlug={orgSlug} role={org.role} />}>
        {canEditOrg(org.role) ? (
          <OrgDetailsSection key={org.id} org={org} orgSlug={orgSlug} />
        ) : org.logoUrl ? (
          <Card size="compact">
            <CardHeader>
              <CardTitle as="h2">{m.org_logo()}</CardTitle>
            </CardHeader>
            <CardContent>
              <OrgLogo org={org} size="xl" />
            </CardContent>
          </Card>
        ) : null}
        {canEditOrgContact(org.role) ? null : <OrgContactSection org={org} />}
      </SideColumn>
      <Link to="/orgs/$orgSlug" params={{ orgSlug }} className="block text-sm underline">
        {m.org_back()}
      </Link>
    </OrganizerPage>
  )
}

const orgDetails = z.object({
  name: orgName,
  supportEmail: orgSupportEmail,
  termsUrl: z.literal('').or(orgTermsUrl),
})

/** What the inputs hold; a blank terms URL clears it. */
type OrgDetails = z.input<typeof orgDetails>

const fieldAtPath = { name: 'name', supportEmail: 'supportEmail', termsUrl: 'termsUrl' } as const

const invalidMessage = {
  name: m.org_name_missing,
  supportEmail: blankOr(m.org_support_email_missing, m.auth_invalid_email),
  termsUrl: m.org_terms_url_malformed,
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

  async function saveDetails(values: OrgDetails) {
    const changes = changedFields(new Map(Object.entries(values)), {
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
  }

  const [error, setError] = useState<string | null>(null)
  const defaultValues: OrgDetails = {
    name: loaded.name,
    supportEmail: loaded.supportEmail,
    termsUrl: loaded.termsUrl ?? '',
  }
  const form = useForm({
    defaultValues,
    ...checkedBy((values: OrgDetails) => {
      const schema = editsContact ? orgDetails : orgDetails.pick({ name: true })
      const { error } = schema.safeParse(values)
      if (!error) return undefined
      const { fields } = issuesByField(error.issues, fieldAtPath, invalidMessage, values)
      return { fields }
    }),
    onSubmit: async ({ value }) => {
      setError(null)
      setError(await saveDetails(value))
    },
  })

  return (
    <Card size="compact">
      <CardHeader>
        <CardTitle as="h2">{m.org_details_title()}</CardTitle>
        <CardDescription>{m.org_settings_description()}</CardDescription>
      </CardHeader>
      <CardContent className="grid items-start justify-start gap-x-10 gap-y-6 sm:grid-cols-[auto_minmax(0,28rem)]">
        <ImagePicker
          label={m.org_logo()}
          preview={<OrgLogo org={org} size="xl" />}
          hasImage={org.logoUrl !== null}
          ratio="1:1"
          outputWidth={1024}
          save={saveLogo}
        />
        <CheckedForm form={form}>
          <form.Field name="name">
            {(field) => (
              <TextField
                {...textFieldProps(field)}
                label={m.org_name()}
                autoComplete="organization"
                maxLength={orgNameLimits.max}
                required
              />
            )}
          </form.Field>
          {editsContact ? (
            <>
              <form.Field name="supportEmail">
                {(field) => (
                  <TextField
                    {...textFieldProps(field)}
                    label={m.org_support_email()}
                    hint={m.org_support_email_hint()}
                    type="email"
                    autoComplete="email"
                    maxLength={orgContactLimits.supportEmailMax}
                    required
                  />
                )}
              </form.Field>
              <form.Field name="termsUrl">
                {(field) => (
                  <TextField
                    {...textFieldProps(field)}
                    label={m.org_terms_url()}
                    hint={m.org_terms_url_hint()}
                    type="url"
                    maxLength={orgContactLimits.termsUrlMax}
                  />
                )}
              </form.Field>
            </>
          ) : null}
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <form.Subscribe selector={(state) => state.isSubmitting}>
            {(saving) => (
              <Button type="submit" className="w-full" working={saving}>
                {saving ? m.org_saving() : m.org_save()}
              </Button>
            )}
          </form.Subscribe>
        </CheckedForm>
      </CardContent>
    </Card>
  )
}
