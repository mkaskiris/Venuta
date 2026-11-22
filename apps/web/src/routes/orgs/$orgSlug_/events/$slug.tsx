import { isDefinedError } from '@orpc/client'
import { useIsMutating, useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, notFound, redirect, useNavigate } from '@tanstack/react-router'
import type { Event } from '@venuta/core'
import { nextStatuses, shortCodeOf } from '@venuta/core/rules'
import { useState } from 'react'
import { canManageEvents } from '#/auth/roles'
import { Alert, AlertDescription } from '#/components/ui/alert'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '#/components/ui/alert-dialog'
import { Button } from '#/components/ui/button'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import { AttendeeList } from '#/modules/event/attendee-list'
import {
  cacheEvent,
  eventQuery,
  eventRegistrationsQuery,
  statusLabel,
} from '#/modules/event/event.queries'
import { EventForm, eventValues } from '#/modules/event/event-form'
import { formatInZone } from '#/modules/event/wall-clock'
import { loadMembership } from '#/modules/organization/org-guard'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/**
 * An Event's manage page: every Member sees it and its attendees; owners and
 * admins edit it, cancel Registrations and cancel the Event. Only the short code after the last
 * hyphen finds it; a stale title goes to the current slug.
 */
export const Route = createFileRoute('/orgs/$orgSlug_/events/$slug')({
  ssr: 'data-only',
  loader: async ({ context, location, params: { orgSlug, slug } }) => {
    await loadMembership(context.queryClient, orgSlug, location)
    const code = shortCodeOf(slug)
    if (!code) throw notFound()
    const event = await context.queryClient.fetchQuery(eventQuery(orgSlug, code)).catch((error) => {
      if (isCode(error, 'NOT_FOUND')) throw notFound()
      throw error
    })
    if (event.slug !== slug) {
      throw redirect({
        to: '/orgs/$orgSlug/events/$slug',
        params: { orgSlug, slug: event.slug },
        replace: true,
      })
    }
  },
  component: ManageEvent,
  notFoundComponent: EventNotFound,
})

function ManageEvent() {
  const { orgSlug, slug } = Route.useParams()
  const code = shortCodeOf(slug) ?? ''
  const { data: org } = useSuspenseQuery({
    ...orpc.org.get.queryOptions({ input: { orgSlug } }),
    // The loader just fetched it.
    refetchOnMount: false,
  })
  const { data: event } = useSuspenseQuery({ ...eventQuery(orgSlug, code), refetchOnMount: false })
  // What the page's next write sends. Set only by its own writes and Reload, never by a
  // background refetch, which would let a stale form overwrite another admin's change.
  const [version, setVersion] = useState(event.version)
  // A Reload remounts the writers, refilling the form and clearing their errors.
  const [reloads, setReloads] = useState(0)
  // Each write sends `version` and adopts the next only once it lands, so a second write
  // sent meanwhile would be refused as a conflict with the page's own first.
  const writing = useIsMutating({ mutationKey: orpc.event.key({ type: 'mutation' }) }) > 0
  const writer = {
    orgSlug,
    event,
    version,
    writing,
    onWritten: setVersion,
    onReloaded: (latest: Event) => {
      setVersion(latest.version)
      setReloads((count) => count + 1)
    },
  }

  return (
    <main className="mx-auto max-w-2xl space-y-6 p-8">
      <header className="space-y-1">
        <h1 className="text-3xl font-bold">{event.title}</h1>
        <p className="text-muted-foreground">{statusLabel(event.status)}</p>
      </header>
      {canManageEvents(org.role) ? <EventStatusActions key={reloads} {...writer} /> : null}
      {event.status !== 'draft' ? (
        <Link to="/events/$slug" params={{ slug: event.slug }} className="block text-sm underline">
          {m.events_public_link()}
        </Link>
      ) : null}
      {canManageEvents(org.role) ? (
        <EditEvent key={reloads} {...writer} />
      ) : (
        <EventDetails event={event} />
      )}
      <AttendeeList orgSlug={orgSlug} event={event} canCancel={canManageEvents(org.role)} />
      <Link to="/orgs/$orgSlug/events" params={{ orgSlug }} className="block text-sm underline">
        {m.events_back()}
      </Link>
    </main>
  )
}

interface WriterProps {
  orgSlug: string
  event: Event
  version: number
  /** One of the page's writes is pending; the others wait for it. */
  writing: boolean
  onWritten: (version: number) => void
  onReloaded: (latest: Event) => void
}

function EditEvent({ orgSlug, event, version, writing, onWritten, onReloaded }: WriterProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const update = useMutation(
    orpc.event.update.mutationOptions({
      onSuccess: async (updated) => {
        onWritten(updated.version)
        cacheEvent(queryClient, orgSlug, updated)
        // A new title is a new slug; the code in it is unchanged.
        await navigate({
          to: '/orgs/$orgSlug/events/$slug',
          params: { orgSlug, slug: updated.slug },
          replace: true,
        })
      },
    }),
  )

  return (
    <div className="space-y-4">
      <EventForm
        defaultValues={eventValues(event)}
        submitLabel={m.events_save()}
        pendingLabel={m.events_saving()}
        pending={update.isPending}
        disabled={writing}
        error={update.isError && !isConflict(update.error) ? m.auth_something_wrong() : null}
        onSave={(input) => update.mutate({ orgSlug, code: event.shortCode, version, event: input })}
      />
      {isConflict(update.error) ? (
        <ConflictAlert orgSlug={orgSlug} code={event.shortCode} onReloaded={onReloaded} />
      ) : null}
      {update.isSuccess ? (
        <output className="block text-sm text-muted-foreground">{m.events_saved()}</output>
      ) : null}
    </div>
  )
}

/** Publishes a Draft Event, moves a Published one back to Draft, or cancels it. */
function EventStatusActions(props: WriterProps) {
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
  const targets = nextStatuses(event.status)
  const target = targets.find((to) => to !== 'cancelled')
  const cancellable = targets.includes('cancelled') && new Date(event.startsAt) > new Date()
  if (!target && !cancellable) return null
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

  return (
    <section className="space-y-2">
      {target && action[target].hint ? (
        <p className="text-sm text-muted-foreground">{action[target].hint}</p>
      ) : null}
      <div className="flex gap-2">
        {target ? (
          <Button
            variant={action[target].variant}
            disabled={writing}
            onClick={() =>
              change.mutate({ orgSlug, code: event.shortCode, version, status: target })
            }
          >
            {change.isPending ? action[target].pendingLabel : action[target].label}
          </Button>
        ) : null}
        {cancellable ? <CancelEvent {...props} /> : null}
      </div>
      {isConflict(change.error) ? (
        <ConflictAlert orgSlug={orgSlug} code={event.shortCode} onReloaded={onReloaded} />
      ) : change.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage(change.error)}</AlertDescription>
        </Alert>
      ) : null}
    </section>
  )
}

/** Cancels the Event, and with it every active Registration, once the organizer confirms. */
function CancelEvent({ orgSlug, event, version, writing, onWritten, onReloaded }: WriterProps) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const cancel = useMutation(
    orpc.event.changeStatus.mutationOptions({
      onSuccess: (changed) => {
        onWritten(changed.version)
        cacheEvent(queryClient, orgSlug, changed)
        setOpen(false)
        void queryClient.invalidateQueries({
          queryKey: eventRegistrationsQuery(orgSlug, event.shortCode).queryKey,
        })
      },
    }),
  )

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (cancel.isPending) return
        cancel.reset()
        setOpen(next)
      }}
    >
      <AlertDialogTrigger asChild>
        <Button variant="destructive" disabled={writing}>
          {m.events_cancel()}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{m.events_cancel_title({ title: event.title })}</AlertDialogTitle>
          <AlertDialogDescription>{m.events_cancel_description()}</AlertDialogDescription>
          {event.registeredCount > 0 ? (
            <AlertDialogDescription>
              {m.events_cancel_attendees({ count: event.registeredCount })}
            </AlertDialogDescription>
          ) : null}
        </AlertDialogHeader>
        {isConflict(cancel.error) ? (
          <ConflictAlert orgSlug={orgSlug} code={event.shortCode} onReloaded={onReloaded} />
        ) : cancel.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{errorMessage(cancel.error)}</AlertDescription>
          </Alert>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={cancel.isPending}>
            {m.events_cancel_keep()}
          </AlertDialogCancel>
          {/* Not AlertDialogAction, which closes the dialog before the cancel lands. */}
          <Button
            variant="destructive"
            disabled={cancel.isPending}
            onClick={() =>
              cancel.mutate({ orgSlug, code: event.shortCode, version, status: 'cancelled' })
            }
          >
            {cancel.isPending ? m.events_cancelling() : m.events_cancel_confirm()}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** Whether a write was refused because the Event changed since the page loaded it. */
function isConflict<E>(error: E) {
  return isDefinedError(error) && error.code === 'EVENT_CONFLICT'
}

function ConflictAlert({
  orgSlug,
  code,
  onReloaded,
}: {
  orgSlug: string
  code: string
  onReloaded: (latest: Event) => void
}) {
  const queryClient = useQueryClient()
  const reload = useMutation({
    mutationFn: () => queryClient.fetchQuery({ ...eventQuery(orgSlug, code), staleTime: 0 }),
    onSuccess: onReloaded,
  })
  return (
    <Alert variant="destructive">
      <AlertDescription>
        <p>{reload.isError ? m.auth_something_wrong() : m.events_conflict()}</p>
        <Button variant="outline" disabled={reload.isPending} onClick={() => reload.mutate()}>
          {m.events_reload()}
        </Button>
      </AlertDescription>
    </Alert>
  )
}

/** What staff see: the Event as entered, with no way to change it. */
function EventDetails({ event }: { event: Event }) {
  const { location } = event
  return (
    <section className="space-y-4">
      <p className="text-sm text-muted-foreground">{m.events_read_only()}</p>
      {event.description ? <p className="whitespace-pre-line">{event.description}</p> : null}
      <dl className="grid grid-cols-[8rem_1fr] gap-2 text-sm [&_dd]:whitespace-pre-line [&_dt]:text-muted-foreground">
        <dt>{m.events_field_starts_at()}</dt>
        <dd>{formatInZone(event.startsAt, event.timeZone)}</dd>
        <dt>{m.events_field_ends_at()}</dt>
        <dd>{formatInZone(event.endsAt, event.timeZone)}</dd>
        <dt>{m.events_field_time_zone()}</dt>
        <dd>{event.timeZone}</dd>
        {location.kind === 'in_person' ? (
          <>
            <dt>{m.events_field_venue_name()}</dt>
            <dd>{location.venueName}</dd>
            <dt>{m.events_field_address()}</dt>
            <dd>{location.address}</dd>
          </>
        ) : (
          <>
            <dt>{m.events_field_url()}</dt>
            <dd>{location.url}</dd>
          </>
        )}
        <dt>{m.events_field_capacity()}</dt>
        <dd>{event.capacity ?? m.events_capacity_unlimited()}</dd>
      </dl>
    </section>
  )
}

function EventNotFound() {
  const { orgSlug } = Route.useParams()
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-8">
      <h1 className="text-2xl font-bold">{m.events_not_found_title()}</h1>
      <p className="text-muted-foreground">{m.events_not_found_description()}</p>
      <Link to="/orgs/$orgSlug/events" params={{ orgSlug }} className="underline">
        {m.events_back()}
      </Link>
    </main>
  )
}
