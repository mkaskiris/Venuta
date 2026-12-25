import { useInfiniteQuery, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { ChevronRight, Plus } from 'lucide-react'
import { canManageEvents } from '#/auth/roles'
import { CardLoadMore } from '#/components/load-more'
import { OrganizerPage, PageHeader } from '#/components/page-section'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardRow, CardRows } from '#/components/ui/card'
import { StatusText } from '#/components/ui/status-text'
import { DateTile } from '#/modules/event/date-tile'
import { orgEventsQuery } from '#/modules/event/event.queries'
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
    <OrganizerPage>
      <PageHeader
        title={m.events_title()}
        description={m.events_description()}
        action={
          canManageEvents(org.role) ? (
            <Button asChild>
              <Link to="/orgs/$orgSlug/events/new" params={{ orgSlug }}>
                <Plus aria-hidden />
                {m.events_new_link()}
              </Link>
            </Button>
          ) : null
        }
      />
      {events.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{m.auth_something_wrong()}</AlertDescription>
        </Alert>
      ) : null}
      {items ? (
        <Card size="compact">
          {items.length ? (
            <CardRows>
              {items.map((event) => (
                <li key={event.id}>
                  <CardRow asChild>
                    <Link to="/orgs/$orgSlug/events/$slug" params={{ orgSlug, slug: event.slug }}>
                      <DateTile size="sm" startsAt={event.startsAt} timeZone={event.timeZone} />
                      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-1.5 sm:flex-nowrap">
                        <div className="min-w-0 wrap-anywhere">
                          <p className="font-semibold">{event.title}</p>
                          <time
                            dateTime={event.startsAt.toISOString()}
                            className="block text-sm text-muted-foreground"
                          >
                            {formatInZone(event.startsAt, event.timeZone)}
                          </time>
                        </div>
                        <StatusText variant={event.status} />
                      </div>
                      <ChevronRight
                        aria-hidden
                        className="hidden size-4 shrink-0 text-muted-foreground sm:block"
                      />
                    </Link>
                  </CardRow>
                </li>
              ))}
            </CardRows>
          ) : (
            <CardContent className="text-muted-foreground">{m.events_empty()}</CardContent>
          )}
          <CardLoadMore query={events} />
        </Card>
      ) : null}
      <Link to="/orgs/$orgSlug" params={{ orgSlug }} className="block text-sm underline">
        {m.org_back()}
      </Link>
    </OrganizerPage>
  )
}
