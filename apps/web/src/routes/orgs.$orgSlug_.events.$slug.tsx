import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, notFound, redirect, useNavigate } from '@tanstack/react-router'
import { type Event, shortCodeOf } from '@venuta/core'
import { useState } from 'react'
import { EventForm, eventValues } from '#/components/event-form'
import { eventQuery, orgEventsQuery, statusLabel } from '#/lib/events'
import { loadMembership } from '#/lib/org-guard'
import { canManageEvents } from '#/lib/org-roles'
import { isCode } from '#/lib/orpc-errors'
import { formatInZone } from '#/lib/wall-clock'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/**
 * An Event's manage page: owners and admins edit it, staff see it. Only the
 * short code after the last hyphen finds it; a stale title goes to the current slug.
 */
export const Route = createFileRoute('/orgs/$orgSlug_/events/$slug')({
  loader: async ({ context, params: { orgSlug, slug } }) => {
    await loadMembership(context.queryClient, orgSlug)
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

  return (
    <main className="mx-auto max-w-2xl space-y-6 p-8">
      <header className="space-y-1">
        <h1 className="text-3xl font-bold">{event.title}</h1>
        <p className="text-muted-foreground">{statusLabel(event.status)}</p>
      </header>
      {canManageEvents(org.role) ? (
        <EditEvent orgSlug={orgSlug} event={event} />
      ) : (
        <EventDetails event={event} />
      )}
      <Link to="/orgs/$orgSlug/events" params={{ orgSlug }} className="block text-sm underline">
        {m.events_back()}
      </Link>
    </main>
  )
}

function EditEvent({ orgSlug, event }: { orgSlug: string; event: Event }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [saved, setSaved] = useState(false)
  const update = useMutation(
    orpc.event.update.mutationOptions({
      onSuccess: async (updated) => {
        queryClient.setQueryData(eventQuery(orgSlug, updated.shortCode).queryKey, updated)
        void queryClient.invalidateQueries({ queryKey: orgEventsQuery(orgSlug).queryKey })
        setSaved(true)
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
        error={update.isError ? m.auth_something_wrong() : null}
        onSave={(input) => {
          setSaved(false)
          update.mutate({ orgSlug, code: event.shortCode, event: input })
        }}
      />
      {saved ? (
        <output className="block text-sm text-muted-foreground">{m.events_saved()}</output>
      ) : null}
    </div>
  )
}

/** What staff see: the Event as entered, with no way to change it. */
function EventDetails({ event }: { event: Event }) {
  const { location } = event
  const rows = [
    [m.events_field_starts_at(), formatInZone(event.startsAt, event.timeZone)],
    [m.events_field_ends_at(), formatInZone(event.endsAt, event.timeZone)],
    [m.events_field_time_zone(), event.timeZone],
    ...(location.kind === 'in_person'
      ? [
          [m.events_field_venue_name(), location.venueName],
          [m.events_field_address(), location.address],
        ]
      : [[m.events_field_url(), location.url]]),
    [m.events_field_capacity(), event.capacity?.toString() ?? m.events_capacity_unlimited()],
  ]

  return (
    <section className="space-y-4">
      <p className="text-sm text-muted-foreground">{m.events_read_only()}</p>
      {event.description ? <p className="whitespace-pre-line">{event.description}</p> : null}
      <dl className="grid grid-cols-[8rem_1fr] gap-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="whitespace-pre-line">{value}</dd>
          </div>
        ))}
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
