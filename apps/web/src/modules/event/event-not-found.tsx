import { Link } from '@tanstack/react-router'
import { Button } from '#/components/ui/button'
import { AuthCard } from '#/modules/identity/auth-card'
import { m } from '#/paraglide/messages'

/** The Org has no such Event, or someone else's Org does. */
export function EventNotFound({ orgSlug }: { orgSlug: string }) {
  return (
    <AuthCard title={m.events_not_found_title()} description={m.events_not_found_description()}>
      <Button asChild variant="outline">
        <Link to="/orgs/$orgSlug/events" params={{ orgSlug }}>
          {m.events_back()}
        </Link>
      </Button>
    </AuthCard>
  )
}
