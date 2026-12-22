import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, notFound, redirect, useNavigate } from '@tanstack/react-router'
import { shortCodeOf } from '@venuta/core/rules'
import { canManageEvents } from '#/auth/roles'
import { Button } from '#/components/ui/button'
import { PosterHeadline } from '#/components/ui/poster-headline'
import { notFoundIfMissing } from '#/lib/orpc-errors'
import { eventQuery } from '#/modules/event/event.queries'
import { EventCover } from '#/modules/event/event-cover'
import { EventNotFound } from '#/modules/event/event-not-found'
import { closedNotice, useEventWriter } from '#/modules/event/event-writer'
import { loadMembership } from '#/modules/organization/org-guard'
import { m } from '#/paraglide/messages'

/**
 * The optional second step of creating an Event: an owner or admin gives it a cover. They can
 * come back to it from the Event's page.
 */
export const Route = createFileRoute('/orgs/$orgSlug_/events/$slug_/media')({
  ssr: 'data-only',
  loader: async ({ context, location, params: { orgSlug, slug } }) => {
    const org = await loadMembership(context.queryClient, orgSlug, location)
    if (!canManageEvents(org.role)) {
      throw redirect({ to: '/orgs/$orgSlug/events/$slug', params: { orgSlug, slug } })
    }
    const code = shortCodeOf(slug)
    if (!code) throw notFound()
    const event = await context.queryClient
      .fetchQuery(eventQuery(orgSlug, code))
      .catch(notFoundIfMissing)
    if (event.slug !== slug) {
      throw redirect({
        to: '/orgs/$orgSlug/events/$slug/media',
        params: { orgSlug, slug: event.slug },
        replace: true,
      })
    }
  },
  component: EventMedia,
  notFoundComponent: () => <EventNotFound orgSlug={Route.useParams().orgSlug} />,
})

function EventMedia() {
  const { orgSlug, slug } = Route.useParams()
  const navigate = useNavigate()
  const { data: event } = useSuspenseQuery(eventQuery(orgSlug, shortCodeOf(slug) ?? ''))
  const { writer, reloads } = useEventWriter(orgSlug, event)
  const closed = closedNotice(event)
  const toEvent = () =>
    navigate({ to: '/orgs/$orgSlug/events/$slug', params: { orgSlug, slug: event.slug } })

  return (
    <main className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-8">
      <header className="space-y-1 border-b pb-4">
        <p className="text-sm font-semibold wrap-anywhere">{event.title}</p>
        <PosterHeadline size="compact">{m.events_media_title()}</PosterHeadline>
        <p className="text-sm text-muted-foreground">{closed ?? m.events_media_description()}</p>
      </header>
      {closed ? null : <EventCover key={reloads} {...writer} />}
      {/* Held while a write is in flight: the Event's page would load the version before it. */}
      <div className="flex gap-2 border-t pt-4">
        <Button disabled={writer.writing} onClick={toEvent}>
          {m.events_media_done()}
        </Button>
        {event.coverUrl || closed ? null : (
          <Button variant="outline" disabled={writer.writing} onClick={toEvent}>
            {m.events_media_skip()}
          </Button>
        )}
      </div>
    </main>
  )
}
