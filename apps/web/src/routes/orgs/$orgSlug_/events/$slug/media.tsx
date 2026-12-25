import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { eventImageSlots } from '@venuta/core/rules'
import { Button } from '#/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '#/components/ui/card'
import { EventImage, EventImagePicker } from '#/modules/event/event-image'
import { useEventWorkspace } from '#/modules/event/event-workspace'
import { m } from '#/paraglide/messages'

/**
 * An Event's cover and banner, which owners and admins change while it takes edits. Creating an Event leads
 * here, so Skip and Done go on to its Overview.
 */
export const Route = createFileRoute('/orgs/$orgSlug_/events/$slug/media')({
  ssr: 'data-only',
  component: EventMedia,
})

/** Side by side, the 16:9 cover and the square banner are equally tall. */
const slots = 'grid max-w-xl items-start gap-8 lg:max-w-4xl lg:grid-cols-[16fr_9fr]'

function EventMedia() {
  const { writer, reloads, readOnly } = useEventWorkspace()
  const { orgSlug, event, writing } = writer
  const navigate = useNavigate()
  const toOverview = () =>
    navigate({ to: '/orgs/$orgSlug/events/$slug', params: { orgSlug, slug: event.slug } })

  return (
    <Card size="compact">
      <CardHeader>
        <CardTitle as="h2">{m.events_media_title()}</CardTitle>
        <CardDescription>{readOnly ?? m.events_media_description()}</CardDescription>
      </CardHeader>
      {readOnly ? (
        <CardContent className={slots}>
          {eventImageSlots.map((slot) => (
            <EventImage key={slot} slot={slot} event={event} />
          ))}
        </CardContent>
      ) : (
        <>
          <CardContent key={reloads} className={slots}>
            {eventImageSlots.map((slot) => (
              <EventImagePicker key={slot} slot={slot} {...writer} />
            ))}
          </CardContent>
          {/* Held while a write is in flight, so its refusal is seen here. */}
          <CardFooter className="gap-2 border-t">
            <Button disabled={writing} onClick={toOverview}>
              {m.events_media_done()}
            </Button>
            {event.coverUrl || event.bannerUrl ? null : (
              <Button variant="outline" disabled={writing} onClick={toOverview}>
                {m.events_media_skip()}
              </Button>
            )}
          </CardFooter>
        </>
      )}
    </Card>
  )
}
