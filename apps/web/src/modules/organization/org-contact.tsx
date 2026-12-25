import { orgContactLimits } from '@venuta/core/rules'
import { EmailField } from '#/components/email-field'
import { TextField } from '#/components/text-field'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import type { InputSize } from '#/components/ui/input'
import { m } from '#/paraglide/messages'

/** The Org's support email input, for creating an Org and for its settings. */
export function SupportEmailField({
  defaultValue,
  size = 'default',
}: {
  defaultValue: string
  size?: InputSize
}) {
  return (
    <EmailField
      name="supportEmail"
      label={m.org_support_email()}
      hint={m.org_support_email_hint()}
      size={size}
      autoComplete="email"
      required
      defaultValue={defaultValue}
      maxLength={orgContactLimits.supportEmailMax}
    />
  )
}

/** The Org's terms URL input; blank clears it. */
export function TermsUrlField({ defaultValue }: { defaultValue: string | null }) {
  return (
    <TextField
      name="termsUrl"
      label={m.org_terms_url()}
      hint={m.org_terms_url_hint()}
      type="url"
      pattern="https://.*"
      defaultValue={defaultValue ?? ''}
      maxLength={orgContactLimits.termsUrlMax}
    />
  )
}

/** The Org's support email and terms URL, for Members who can't change them. */
export function OrgContactSection({
  org,
}: {
  org: { supportEmail: string; termsUrl: string | null }
}) {
  return (
    <Card size="compact">
      <CardHeader>
        <CardTitle as="h2">{m.org_contact_title()}</CardTitle>
        <CardDescription>{m.org_contact_owner_only()}</CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-y-3">
          <dt className="font-semibold">{m.org_support_email()}</dt>
          <dd className="mb-2 wrap-anywhere sm:mb-0">{org.supportEmail}</dd>
          <dt className="font-semibold">{m.org_terms_url()}</dt>
          <dd className="wrap-anywhere">{org.termsUrl ?? m.org_terms_url_none()}</dd>
        </dl>
      </CardContent>
    </Card>
  )
}
