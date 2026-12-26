import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, notFound, Outlet, redirect, useMatch } from '@tanstack/react-router'
import { shortCodeOf } from '@venuta/core/rules'
import { useEffect, useRef } from 'react'
import { canManageEvents } from '#/auth/roles'
import { OrganizerPage } from '#/components/page-section'
import { AppNotFound } from '#/components/route-fallbacks'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { errorMessage, notFoundIfMissing } from '#/lib/orpc-errors'
import { eventQuery } from '#/modules/event/event.queries'
import { useEventDetailsEditor } from '#/modules/event/event-details-editor'
import { EventHeader } from '#/modules/event/event-header'
import { EventNotFound } from '#/modules/event/event-not-found'
import { EventSections, useEventSection } from '#/modules/event/event-sections'
import { EventWorkspace } from '#/modules/event/event-workspace'
import {
  ConflictAlert,
  closedNotice,
  type EventWriter,
  isConflict,
  useEventWriter,
} from '#/modules/event/event-writer'
import { loadMembership } from '#/modules/organization/org-guard'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/**
 * An Event's workspace, which every Member sees: its header and section navigation around the
 * open section. It holds the `version` every section's writes share. Only the short code after
 * the last hyphen finds the Event; a stale title goes to the same section under the current slug.
 */
export const Route = createFileRoute('/orgs/$orgSlug_/events/$slug')({
  ssr: 'data-only',
  loader: async ({ context, location, params: { orgSlug, slug } }) => {
    await loadMembership(context.queryClient, orgSlug, location)
    const code = shortCodeOf(slug)
    if (!code) throw notFound()
    const event = await context.queryClient
      .fetchQuery(eventQuery(orgSlug, code))
      .catch(notFoundIfMissing)
    if (event.slug !== slug) {
      throw redirect({
        to: '.',
        params: (current) => ({ ...current, slug: event.slug }),
        search: true,
        replace: true,
      })
    }
  },
  // Another Event starts afresh, with its own version and draft; a rename keeps them.
  remountDeps: ({ params }) => [params.orgSlug, shortCodeOf(params.slug)],
  component: ManageEvent,
  notFoundComponent: () => <EventNotFound orgSlug={Route.useParams().orgSlug} />,
})

function ManageEvent() {
  const { orgSlug, slug } = Route.useParams()
  const { data: org } = useSuspenseQuery(orpc.org.get.queryOptions({ input: { orgSlug } }))
  const { data: event } = useSuspenseQuery(eventQuery(orgSlug, shortCodeOf(slug) ?? ''))
  const { writer: shared, reloads } = useEventWriter(orgSlug, event)
  const details = useEventDetailsEditor(shared)
  const writer: EventWriter = {
    ...shared,
    onReloaded: (latest) => {
      shared.onReloaded(latest)
      details.reset(latest)
    },
  }
  // A Reload takes away the button pressed for it, and remounts the header.
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (reloads) title.current?.focus({ preventScroll: true })
  }, [reloads])
  const section = useEventSection()
  if (useMatch({ from: '/orgs/$orgSlug_/events/$slug/preview', shouldThrow: false })) {
    return <Outlet />
  }
  if (!section) return <AppNotFound />

  const manager = canManageEvents(org.role)
  const readOnly = closedNotice(event) ?? (manager ? null : m.events_read_only())

  return (
    <OrganizerPage>
      <EventHeader key={`status-${reloads}`} {...writer} manager={manager} titleRef={title} />
      <EventSections orgSlug={orgSlug} slug={event.slug} current={section} />
      {/* Details shows its own refusal, beside the form. */}
      {section === 'details' ? null : (
        <DetailsRefusal writer={writer} error={details.update.error} />
      )}
      <EventWorkspace value={{ writer, details, reloads, manager, readOnly }}>
        <Outlet />
      </EventWorkspace>
    </OrganizerPage>
  )
}

/** Why a save of the Details was refused, for a person who has moved to another section. */
function DetailsRefusal({
  writer: { orgSlug, event, onReloaded },
  error,
}: {
  writer: EventWriter
  error: ReturnType<typeof useEventDetailsEditor>['update']['error']
}) {
  if (!error) return null
  return isConflict(error) ? (
    <ConflictAlert
      orgSlug={orgSlug}
      code={event.shortCode}
      intro={m.events_details_not_saved()}
      onReloaded={onReloaded}
    />
  ) : (
    <Alert variant="destructive">
      <AlertDescription>
        <p>{m.events_details_not_saved()}</p>
        <p>{errorMessage(error)}</p>
      </AlertDescription>
    </Alert>
  )
}
