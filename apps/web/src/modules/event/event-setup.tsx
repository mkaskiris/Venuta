import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { StatusText } from '#/components/ui/status-text'
import { m } from '#/paraglide/messages'
import { speakersQuery, ticketTypesQuery } from './event.queries'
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
  const simpleFree = ticketTypes?.length === 1 && ticketTypes[0]?.priceCents === 0

  return (
    <section className="space-y-3">
      <h2 className="text-2xl">{m.events_setup()}</h2>
      <ul className="divide-y border-y">
        <SetupRow section="details" done>
          {event.title}
        </SetupRow>
        <SetupRow section="media" done={event.coverUrl !== null}>
          {event.coverUrl === null ? m.events_setup_optional() : m.events_setup_cover_added()}
        </SetupRow>
        <SetupRow section="speakers" done={Boolean(speakers.data?.length)}>
          {speakers.data
            ? speakers.data.length
              ? m.speakers_added({ count: speakers.data.length })
              : m.events_setup_optional()
            : speakers.isError
              ? m.auth_something_wrong()
              : null}
        </SetupRow>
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

function SetupRow({
  section,
  done = false,
  children,
}: {
  section: 'details' | 'media' | 'speakers' | 'tickets'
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
