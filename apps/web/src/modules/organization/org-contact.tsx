import { orgContactLimits } from '@venuta/core/rules'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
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
export function OrgContactCard({
  org,
}: {
  org: { supportEmail: string; termsUrl: string | null }
}) {
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>
          <h2 className="text-xl">{m.org_contact_title()}</h2>
        </CardTitle>
        <CardDescription>{m.org_contact_owner_only()}</CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="space-y-2 text-sm">
          <div>
            <dt className="font-medium">{m.org_support_email()}</dt>
            <dd>{org.supportEmail}</dd>
          </div>
          <div>
            <dt className="font-medium">{m.org_terms_url()}</dt>
            <dd className="break-all">{org.termsUrl ?? m.org_terms_url_none()}</dd>
          </div>
        </dl>
      </CardContent>
    </Card>
  )
}
