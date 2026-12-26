import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import { m } from '#/paraglide/messages'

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
