import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { Button } from '#/components/ui/button'
import { CoverImage } from '#/modules/event/cover-image'
import { EventCover } from '#/modules/event/event-cover'
import { useEventWorkspace } from '#/modules/event/event-workspace'
import { m } from '#/paraglide/messages'

/**
 * An Event's cover, which owners and admins change while it takes edits. Creating an Event leads
 * here, so Skip and Done go on to its Overview.
 */
export const Route = createFileRoute('/orgs/$orgSlug_/events/$slug/media')({
  ssr: 'data-only',
  component: EventMedia,
})

function EventMedia() {
  const { writer, reloads, readOnly } = useEventWorkspace()
  const { orgSlug, event, writing } = writer
  const navigate = useNavigate()
  const toOverview = () =>
    navigate({ to: '/orgs/$orgSlug/events/$slug', params: { orgSlug, slug: event.slug } })

  return (
    <section className="space-y-4">
      <header className="space-y-1">
        <h2 className="text-2xl">{m.events_media_title()}</h2>
        <p className="text-sm text-muted-foreground">{readOnly ?? m.events_media_description()}</p>
      </header>
      {readOnly ? (
        <div className="max-w-xl">
          <CoverImage src={event.coverUrl} />
        </div>
      ) : (
        <>
          <EventCover key={reloads} {...writer} />
          {/* Held while a write is in flight, so its refusal is seen here. */}
          <div className="flex gap-2 border-t pt-4">
            <Button disabled={writing} onClick={toOverview}>
              {m.events_media_done()}
            </Button>
            {event.coverUrl ? null : (
              <Button variant="outline" disabled={writing} onClick={toOverview}>
                {m.events_media_skip()}
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  )
}
