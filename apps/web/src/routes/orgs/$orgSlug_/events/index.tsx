import { useInfiniteQuery, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { canManageEvents } from '#/auth/roles'
import { LoadMore } from '#/components/load-more'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { PosterHeadline } from '#/components/ui/poster-headline'
import { StatusText } from '#/components/ui/status-text'
import { orgEventsQuery } from '#/modules/event/event.queries'
import { CoverImage } from '#/modules/event/event-cover'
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
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-8">
      <header className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <PosterHeadline size="compact">{m.events_title()}</PosterHeadline>
          <p className="text-sm text-muted-foreground">{m.events_description()}</p>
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
          <ul className="divide-y border-y">
            {items.map((event) => (
              <li
                key={event.id}
                className="grid grid-cols-[6rem_1fr] items-center gap-x-4 gap-y-1 py-3 sm:grid-cols-[9rem_1fr_16rem_7rem]"
              >
                <div className="row-span-3 self-start sm:row-span-1">
                  <CoverImage src={event.coverUrl} />
                </div>
                <Link
                  to="/orgs/$orgSlug/events/$slug"
                  params={{ orgSlug, slug: event.slug }}
                  className="w-fit font-semibold wrap-anywhere no-underline hover:underline"
                >
                  {event.title}
                </Link>
                <time
                  dateTime={event.startsAt.toISOString()}
                  className="text-sm text-muted-foreground tabular-nums"
                >
                  {formatInZone(event.startsAt, event.timeZone)}
                </time>
                <StatusText variant={event.status} />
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
