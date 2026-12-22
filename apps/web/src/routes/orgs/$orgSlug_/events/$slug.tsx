import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, notFound, Outlet, redirect } from '@tanstack/react-router'
import { nextStatus, shortCodeOf } from '@venuta/core/rules'
import { ArrowLeft, ExternalLink } from 'lucide-react'
import { canManageEvents } from '#/auth/roles'
import { ConfirmCancel } from '#/components/confirm-cancel'
import { AppNotFound } from '#/components/route-fallbacks'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { PosterHeadline } from '#/components/ui/poster-headline'
import { StatusText } from '#/components/ui/status-text'
import { errorMessage, notFoundIfMissing } from '#/lib/orpc-errors'
import {
  cacheEvent,
  eventQuery,
  invalidateEventSeats,
  ticketTypesQuery,
} from '#/modules/event/event.queries'
import { useEventDetailsEditor } from '#/modules/event/event-details-editor'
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
  const section = useEventSection()
  if (!section) return <AppNotFound />

  const manager = canManageEvents(org.role)
  const readOnly = closedNotice(event) ?? (manager ? null : m.events_read_only())

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-8">
      <header className="space-y-3">
        <Link
          to="/orgs/$orgSlug/events"
          params={{ orgSlug }}
          aria-label={m.events_back()}
          className="inline-flex min-h-11 items-center gap-1.5 text-sm"
        >
          <ArrowLeft aria-hidden className="size-4" />
          {m.org_events_link()}
        </Link>
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          {/* Overview shows them itself, in the Event's summary. */}
          {section === 'overview' ? null : (
            <div className="min-w-0 space-y-2">
              <StatusText variant={event.status} />
              <PosterHeadline size="compact">{event.title}</PosterHeadline>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 lg:ml-auto lg:max-w-md lg:justify-end">
            {event.status !== 'draft' ? (
              <Button asChild variant="outline">
                <Link to="/events/$slug" params={{ slug: event.slug }}>
                  {m.events_public_link()}
                  <ExternalLink aria-hidden />
                </Link>
              </Button>
            ) : null}
            {manager ? <EventStatusActions key={`status-${reloads}`} {...writer} /> : null}
          </div>
        </div>
      </header>
      <EventSections orgSlug={orgSlug} slug={event.slug} current={section} />
      {/* Details shows its own refusal, beside the form. */}
      {section === 'details' ? null : (
        <DetailsRefusal writer={writer} error={details.update.error} />
      )}
      <EventWorkspace value={{ writer, details, reloads, manager, readOnly }}>
        <Outlet />
      </EventWorkspace>
    </main>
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

/** Publishes a Draft Event, moves a Published one back to Draft, or cancels it before it starts. */
function EventStatusActions(props: EventWriter) {
  const { orgSlug, event, version, writing, onWritten, onReloaded } = props
  const queryClient = useQueryClient()
  const change = useMutation(
    orpc.event.changeStatus.mutationOptions({
      onSuccess: (changed) => {
        onWritten(changed.version)
        cacheEvent(queryClient, orgSlug, changed)
      },
    }),
  )
  const target = nextStatus(event.status)
  if (!target) return null
  const action = {
    published: {
      label: m.events_publish(),
      pendingLabel: m.events_publishing(),
      variant: 'default',
      hint: m.events_draft_hint(),
    },
    draft: {
      label: m.events_move_to_draft(),
      pendingLabel: m.events_moving_to_draft(),
      variant: 'outline',
      hint: null,
    },
  } as const
  const primary = action[target]
  // Only hides the button: the server refuses a cancel once the Event starts.
  const started = new Date(event.startsAt) <= new Date()

  return (
    <>
      {primary.hint ? (
        <p className="text-sm text-muted-foreground lg:text-right">{primary.hint}</p>
      ) : null}
      <Button
        variant={primary.variant}
        disabled={writing}
        onClick={() => change.mutate({ orgSlug, code: event.shortCode, version, status: target })}
      >
        {change.isPending ? primary.pendingLabel : primary.label}
      </Button>
      {event.status === 'published' && !started ? <CancelEvent {...props} /> : null}
      {isConflict(change.error) ? (
        <ConflictAlert orgSlug={orgSlug} code={event.shortCode} onReloaded={onReloaded} />
      ) : change.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage(change.error)}</AlertDescription>
        </Alert>
      ) : null}
    </>
  )
}

/** Cancels the Event, and with it every active Registration, once the organizer confirms. */
function CancelEvent({ orgSlug, event, version, writing, onWritten, onReloaded }: EventWriter) {
  const queryClient = useQueryClient()
  const cancel = useMutation(
    orpc.event.cancel.mutationOptions({
      onSuccess: (cancelled) => {
        onWritten(cancelled.version)
        cacheEvent(queryClient, orgSlug, cancelled)
        void invalidateEventSeats(queryClient, orgSlug, event.shortCode)
        void queryClient.invalidateQueries({
          queryKey: ticketTypesQuery(orgSlug, event.shortCode).queryKey,
        })
      },
    }),
  )

  return (
    <ConfirmCancel
      trigger={
        <Button variant="destructive" disabled={writing}>
          {m.events_cancel()}
        </Button>
      }
      title={m.events_cancel_title({ title: event.title })}
      description={[
        m.events_cancel_description(),
        ...(event.registeredCount > 0
          ? [m.events_attendees_notified({ count: event.registeredCount })]
          : []),
        ...(event.checkedInCount > 0
          ? [m.events_cancel_checked_in({ count: event.checkedInCount })]
          : []),
        ...(event.hasPaidOrders ? [m.events_cancel_refund()] : []),
      ]}
      keepLabel={m.events_cancel_keep()}
      confirmLabel={m.events_cancel_confirm()}
      pendingLabel={m.events_cancelling()}
      mutation={cancel}
      alert={
        isConflict(cancel.error) ? (
          <ConflictAlert orgSlug={orgSlug} code={event.shortCode} onReloaded={onReloaded} />
        ) : undefined
      }
      onConfirm={(close) =>
        cancel.mutate({ orgSlug, code: event.shortCode, version }, { onSuccess: close })
      }
    />
  )
}
