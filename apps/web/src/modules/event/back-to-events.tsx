import { Link } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { m } from '#/paraglide/messages'

/** The way back to the Org's Events, above the title of a page about one. */
export function BackToEvents({ orgSlug }: { orgSlug: string }) {
  return (
    <Link
      to="/orgs/$orgSlug/events"
      params={{ orgSlug }}
      aria-label={m.events_back()}
      className="-my-2 inline-flex min-h-11 items-center gap-1.5 text-sm text-muted-foreground no-underline hover:text-foreground"
    >
      <ArrowLeft aria-hidden className="size-4" />
      {m.org_events_link()}
    </Link>
  )
}
