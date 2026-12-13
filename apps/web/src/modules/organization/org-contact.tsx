import { orgContactLimits } from '@venuta/core/rules'
import { PageSection } from '#/components/page-section'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { m } from '#/paraglide/messages'

/** The Org's support email input, for creating an Org and for its settings. */
export function SupportEmailField({ defaultValue }: { defaultValue: string }) {
  return (
    <div className="space-y-2">
      <Label htmlFor="supportEmail">{m.org_support_email()}</Label>
      <Input
        id="supportEmail"
        name="supportEmail"
        type="email"
        autoComplete="email"
        required
        defaultValue={defaultValue}
        maxLength={orgContactLimits.supportEmailMax}
        aria-describedby="supportEmail-hint"
      />
      <p id="supportEmail-hint" className="text-sm text-muted-foreground">
        {m.org_support_email_hint()}
      </p>
    </div>
  )
}

/** The Org's terms URL input; blank clears it. */
export function TermsUrlField({ defaultValue }: { defaultValue: string | null }) {
  return (
    <div className="space-y-2">
      <Label htmlFor="termsUrl">{m.org_terms_url()}</Label>
      <Input
        id="termsUrl"
        name="termsUrl"
        type="url"
        pattern="https://.*"
        defaultValue={defaultValue ?? ''}
        maxLength={orgContactLimits.termsUrlMax}
        aria-describedby="termsUrl-hint"
      />
      <p id="termsUrl-hint" className="text-sm text-muted-foreground">
        {m.org_terms_url_hint()}
      </p>
    </div>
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
