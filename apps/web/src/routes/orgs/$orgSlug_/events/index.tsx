import { useInfiniteQuery, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { canManageEvents } from '#/auth/roles'
import { LoadMore } from '#/components/load-more'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { orgEventsQuery, statusLabel } from '#/modules/event/event.queries'
import { formatInZone } from '#/modules/event/wall-clock'
import { loadMembership } from '#/modules/organization/org-guard'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/** Every Member sees the Org's Events; owners and admins can start a new one. */
export const Route = createFileRoute('/orgs/$orgSlug_/events/')({
  ssr: 'data-only',
  loader: async ({ context, location, params: { orgSlug } }) => {
    await loadMembership(context.queryClient, orgSlug, location)
    await context.queryClient.prefetchInfiniteQuery(orgEventsQuery(orgSlug))
  },
  component: OrgEvents,
})

function OrgEvents() {
  const { orgSlug } = Route.useParams()
  const { data: org } = useSuspenseQuery({
    ...orpc.org.get.queryOptions({ input: { orgSlug } }),
    // The loader just fetched it.
    refetchOnMount: false,
  })
  const events = useInfiniteQuery(orgEventsQuery(orgSlug))
  const items = events.data?.pages.flatMap((page) => page.items)

  return (
    <main className="mx-auto max-w-2xl space-y-6 p-8">
      <header className="grid grid-cols-[1fr_auto] items-start gap-4">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold">{m.events_title()}</h1>
          <p className="text-muted-foreground">{m.events_description()}</p>
        </div>
        {canManageEvents(org.role) ? (
          <Button asChild>
            <Link to="/orgs/$orgSlug/events/new" params={{ orgSlug }}>
              {m.events_new_link()}
            </Link>
          </Button>
        ) : null}
      </header>
      {events.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{m.auth_something_wrong()}</AlertDescription>
        </Alert>
      ) : null}
      {items &&
        (items.length ? (
          <ul className="divide-y rounded-md border">
            {items.map((event) => (
              <li key={event.id} className="space-y-1 p-3">
                <Link
                  to="/orgs/$orgSlug/events/$slug"
                  params={{ orgSlug, slug: event.slug }}
                  className="font-medium underline"
                >
                  {event.title}
                </Link>
                <p className="text-sm text-muted-foreground">
                  {m.events_item_when({
                    start: formatInZone(event.startsAt, event.timeZone),
                    status: statusLabel(event.status),
                  })}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{m.events_empty()}</p>
        ))}
      <LoadMore query={events} />
      <Link to="/orgs/$orgSlug" params={{ orgSlug }} className="block text-sm underline">
        {m.org_back()}
      </Link>
    </main>
  )
}
