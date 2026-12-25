import { orgContactLimits } from '@venuta/core/rules'
import { EmailField } from '#/components/email-field'
import { PageSection } from '#/components/page-section'
import { TextField } from '#/components/text-field'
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
    <PageSection title={m.org_contact_title()} description={m.org_contact_owner_only()}>
      <dl className="divide-y border-t text-sm">
        <div className="grid gap-1 py-3 sm:grid-cols-[10rem_1fr] sm:gap-4">
          <dt className="font-semibold">{m.org_support_email()}</dt>
          <dd className="wrap-anywhere">{org.supportEmail}</dd>
        </div>
        <div className="grid gap-1 py-3 sm:grid-cols-[10rem_1fr] sm:gap-4">
          <dt className="font-semibold">{m.org_terms_url()}</dt>
          <dd className="wrap-anywhere">{org.termsUrl ?? m.org_terms_url_none()}</dd>
        </div>
      </dl>
    </PageSection>
  )
}
