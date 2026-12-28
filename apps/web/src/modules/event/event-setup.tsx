import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import {
  Card,
  CardDescription,
  CardHeader,
  CardRow,
  CardRows,
  CardTitle,
} from '#/components/ui/card'
import { StatusText } from '#/components/ui/status-text'
import { m } from '#/paraglide/messages'
import { performersQuery, sessionsQuery, ticketTypesQuery } from './event.queries'
import { SectionLink, sections } from './event-sections'
import { useEventWorkspace } from './event-workspace'
import { hasEnded } from './event-writer'
import { priceLabel } from './price'

/** What a Draft has so far, each part opening its section, and for owners and admins whether it is ready to publish. */
export function EventSetup() {
  const { writer, manager } = useEventWorkspace()
  const { orgSlug, event } = writer
  // Not suspended on: the sections stay in reach even when they fail to load.
  const { data: ticketTypes, isError } = useQuery(ticketTypesQuery(orgSlug, event.shortCode))
  const performers = useQuery(performersQuery(orgSlug, event.shortCode))
  const sessions = useQuery(sessionsQuery(orgSlug, event.shortCode))
  const images = [
    event.coverUrl && m.events_setup_cover_added(),
    event.bannerUrl && m.events_setup_banner_added(),
  ].filter(Boolean)
  const simpleFree = ticketTypes?.length === 1 && ticketTypes[0]?.priceCents === 0

  return (
    <Card size="compact">
      <CardHeader>
        <CardTitle as="h2">{m.events_setup()}</CardTitle>
        {manager && ticketTypes && !hasEnded(event) ? (
          <CardDescription>
            {simpleFree ? m.events_setup_ready() : m.events_setup_review_tickets()}
          </CardDescription>
        ) : null}
      </CardHeader>
      <CardRows>
        <SetupRow section="details" done>
          {event.title}
        </SetupRow>
        <SetupRow section="media" done={images.length > 0}>
          {images.join(' · ') || m.events_setup_optional()}
        </SetupRow>
        <OptionalRow section="lineUp" added={performers} label={m.performers_added} />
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
      </CardRows>
    </Card>
  )
}

/** A part a Draft can do without: optional while empty, then how many were added. */
function OptionalRow({
  section,
  added: { data, isError },
  label,
}: {
  section: 'lineUp' | 'agenda'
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
  section: 'details' | 'media' | 'lineUp' | 'agenda' | 'tickets'
  done?: boolean
  children: ReactNode
}) {
  const { orgSlug, event } = useEventWorkspace().writer
  const { icon: Icon, label } = sections[section]
  return (
    <li>
      <CardRow asChild>
        <SectionLink id={section} orgSlug={orgSlug} slug={event.slug}>
          <span className="grid size-9 shrink-0 place-items-center rounded-md bg-secondary text-secondary-foreground">
            <Icon aria-hidden className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{label()}</span>
            <span className="block text-sm wrap-anywhere text-muted-foreground">{children}</span>
          </span>
          {done ? <StatusText variant="done" /> : null}
          <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        </SectionLink>
      </CardRow>
    </li>
  )
}
