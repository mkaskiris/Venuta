import { createFileRoute } from '@tanstack/react-router'
import { CalendarDays, MapPin, Video } from 'lucide-react'
import { StubPanel } from '#/components/ui/card'
import { PosterHeadline } from '#/components/ui/poster-headline'
import { StatusText } from '#/components/ui/status-text'
import { useEventWorkspace } from '#/modules/event/event-workspace'
import { formatInZone } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'

/** An Event at a glance: its date, status, title, time and place. */
export const Route = createFileRoute('/orgs/$orgSlug_/events/$slug/')({
  ssr: 'data-only',
  component: EventOverview,
})

function EventOverview() {
  const { event } = useEventWorkspace().writer
  const { location, timeZone } = event
  const start = new Date(event.startsAt)

  return (
    <div className="flex min-w-0 items-center gap-5">
      <div className="hidden w-28 shrink-0 sm:block" aria-hidden="true">
        <StubPanel>
          <span className="text-center font-display text-[27px] leading-[1.15] uppercase">
            {start.toLocaleDateString(getLocale(), { day: 'numeric', timeZone })}
            <br />
            {start.toLocaleDateString(getLocale(), { month: 'short', timeZone })}
          </span>
        </StubPanel>
      </div>
      <div className="min-w-0 space-y-2">
        <StatusText variant={event.status} />
        <PosterHeadline size="compact">{event.title}</PosterHeadline>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <time className="flex items-center gap-1.5" dateTime={start.toISOString()}>
            <CalendarDays aria-hidden className="size-4 shrink-0" />
            {formatInZone(event.startsAt, timeZone)}
          </time>
          <span className="flex items-center gap-1.5 wrap-anywhere">
            {location.kind === 'in_person' ? (
              <>
                <MapPin aria-hidden className="size-4 shrink-0" />
                {location.venueName}
              </>
            ) : (
              <>
                <Video aria-hidden className="size-4 shrink-0" />
                {m.events_location_online()}
              </>
            )}
          </span>
        </div>
      </div>
    </div>
  )
}
