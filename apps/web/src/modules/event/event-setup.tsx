import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { StatusText } from '#/components/ui/status-text'
import { m } from '#/paraglide/messages'
import { sessionsQuery, speakersQuery, ticketTypesQuery } from './event.queries'
import { SectionLink, sections } from './event-sections'
import { EventStatusActions } from './event-status-actions'
import { useEventWorkspace } from './event-workspace'
import { hasEnded } from './event-writer'
import { priceLabel } from './price'

/** What a Draft has so far, each part opening its section, and for owners and admins its Publish button. */
export function EventSetup() {
  const { writer, reloads, manager } = useEventWorkspace()
  const { orgSlug, event } = writer
  // Not suspended on: Publish shows even when they fail to load.
  const { data: ticketTypes, isError } = useQuery(ticketTypesQuery(orgSlug, event.shortCode))
  const speakers = useQuery(speakersQuery(orgSlug, event.shortCode))
  const sessions = useQuery(sessionsQuery(orgSlug, event.shortCode))
  const images = [
    event.coverUrl && m.events_setup_cover_added(),
    event.bannerUrl && m.events_setup_banner_added(),
  ].filter(Boolean)
  const simpleFree = ticketTypes?.length === 1 && ticketTypes[0]?.priceCents === 0

  return (
    <section className="space-y-3">
      <h2 className="text-2xl">{m.events_setup()}</h2>
      <ul className="divide-y border-y">
        <SetupRow section="details" done>
          {event.title}
        </SetupRow>
        <SetupRow section="media" done={images.length > 0}>
          {images.join(' · ') || m.events_setup_optional()}
        </SetupRow>
        <OptionalRow section="speakers" added={speakers} label={m.speakers_added} />
        <OptionalRow section="agenda" added={sessions} label={m.agenda_added} />
        <SetupRow section="tickets">
          {ticketTypes
            ? ticketTypes.map(({ id, name, priceCents }) => (
                <span key={id} className="block">
                  {name} · {priceLabel(priceCents, event.currency)}
                </span>
              ))
            : isError
              ? m.auth_something_wrong()
              : null}
        </SetupRow>
      </ul>
      {hasEnded(event) ? (
        <p>{m.events_draft_ended()}</p>
      ) : manager ? (
        <div className="flex flex-col items-start gap-3">
          {ticketTypes ? (
            <p className="font-semibold">
              {simpleFree ? m.events_setup_ready() : m.events_setup_review_tickets()}
            </p>
          ) : null}
          <EventStatusActions key={reloads} {...writer} />
        </div>
      ) : null}
    </section>
  )
}

/** A part a Draft can do without: optional while empty, then how many were added. */
function OptionalRow({
  section,
  added: { data, isError },
  label,
}: {
  section: 'speakers' | 'agenda'
  added: { data: unknown[] | undefined; isError: boolean }
  label: (inputs: { count: number }) => string
}) {
  return (
    <SetupRow section={section} done={Boolean(data?.length)}>
      {data
        ? data.length
          ? label({ count: data.length })
          : m.events_setup_optional()
        : isError
          ? m.auth_something_wrong()
          : null}
    </SetupRow>
  )
}

function SetupRow({
  section,
  done = false,
  children,
}: {
  section: 'details' | 'media' | 'speakers' | 'agenda' | 'tickets'
  done?: boolean
  children: ReactNode
}) {
  const { orgSlug, event } = useEventWorkspace().writer
  const { icon: Icon, label } = sections[section]
  return (
    <li>
      <SectionLink
        id={section}
        orgSlug={orgSlug}
        slug={event.slug}
        className="flex min-h-11 items-center gap-3 py-3 no-underline hover:bg-muted"
      >
        <Icon aria-hidden className="size-4 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{label()}</span>
          <span className="block text-sm wrap-anywhere text-muted-foreground">{children}</span>
        </span>
        {done ? <StatusText variant="done" /> : null}
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </SectionLink>
    </li>
  )
}
