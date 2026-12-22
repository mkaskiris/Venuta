import { isDefinedError } from '@orpc/client'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { errorMessage } from '#/lib/orpc-errors'
import { cacheEvent, type Event, eventQuery } from '#/modules/event/event.queries'
import { CoverImage } from '#/modules/event/event-cover'
import { EventForm, eventValues } from '#/modules/event/event-form'
import { useEventWorkspace } from '#/modules/event/event-workspace'
import { ConflictAlert, type EventWriter, isConflict } from '#/modules/event/event-writer'
import { formatInZone } from '#/modules/event/wall-clock'
import { useAccountCurrency } from '#/modules/organization/payment-account.queries'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/** An Event's details: a form for owners and admins while it takes edits, read-only otherwise. */
export const Route = createFileRoute('/orgs/$orgSlug_/events/$slug/details')({
  ssr: 'data-only',
  component: Details,
})

function Details() {
  const { writer, reloads, readOnly } = useEventWorkspace()
  return readOnly ? (
    <EventDetails event={writer.event} notice={readOnly} />
  ) : (
    <EditEvent key={reloads} {...writer} />
  )
}

function EditEvent({ orgSlug, event, version, writing, onWritten, onReloaded }: EventWriter) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const accountCurrency = useAccountCurrency(orgSlug)
  const open = useRef(false)
  useEffect(() => {
    open.current = true
    return () => {
      open.current = false
    }
  }, [])
  const update = useMutation(
    orpc.event.update.mutationOptions({
      onSuccess: async (updated) => {
        cacheEvent(queryClient, orgSlug, updated)
        // Left before the save landed: a form opened since then holds the values from before it,
        // which its own save would restore, so it is refilled.
        if (open.current) onWritten(updated.version)
        else onReloaded(updated)
        // A new title is a new slug. The person may be in another section by now, or have left.
        await navigate({
          to: '.',
          params: (current) =>
            current.slug === event.slug ? { ...current, slug: updated.slug } : current,
          search: true,
          replace: true,
        })
      },
      onError: (error) => {
        // Refused for good, so the refetched Event swaps the form for the read-only view
        // or locks its currency.
        if (
          isDefinedError(error) &&
          (error.code === 'EVENT_CANCELLED' ||
            error.code === 'EVENT_ENDED' ||
            error.code === 'CURRENCY_LOCKED')
        ) {
          void queryClient.invalidateQueries({
            queryKey: eventQuery(orgSlug, event.shortCode).queryKey,
          })
        }
      },
    }),
  )

  return (
    <section className="space-y-4">
      <h2 className="text-2xl">{m.events_edit_title()}</h2>
      <div className="max-w-3xl">
        <EventForm
          defaultValues={eventValues(event)}
          submitLabel={m.events_save()}
          pendingLabel={m.events_saving()}
          pending={update.isPending}
          disabled={writing}
          error={isConflict(update.error) ? null : errorMessage(update.error)}
          registeredCount={event.registeredCount}
          accountCurrency={accountCurrency}
          currencyLocked={event.hasOrders}
          onSave={(input) =>
            update.mutate({ orgSlug, code: event.shortCode, version, event: input })
          }
        />
      </div>
      {isConflict(update.error) ? (
        <ConflictAlert orgSlug={orgSlug} code={event.shortCode} onReloaded={onReloaded} />
      ) : null}
      {update.isSuccess ? (
        <output className="block text-sm text-muted-foreground">{m.events_saved()}</output>
      ) : null}
    </section>
  )
}

/** The Event as entered, with no way to change it, and `notice` saying why. */
function EventDetails({ event, notice }: { event: Event; notice: string }) {
  const { location } = event
  return (
    <section className="space-y-3 wrap-anywhere">
      <p className="text-sm text-muted-foreground">{notice}</p>
      {event.coverUrl ? (
        <div className="max-w-xl">
          <CoverImage src={event.coverUrl} />
        </div>
      ) : null}
      {event.description ? <p className="whitespace-pre-line">{event.description}</p> : null}
      <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-2 text-sm [&_dd]:whitespace-pre-line [&_dt]:text-muted-foreground">
        <dt>{m.events_field_starts_at()}</dt>
        <dd>{formatInZone(event.startsAt, event.timeZone)}</dd>
        <dt>{m.events_field_ends_at()}</dt>
        <dd>{formatInZone(event.endsAt, event.timeZone)}</dd>
        <dt>{m.events_field_time_zone()}</dt>
        <dd>{event.timeZone}</dd>
        {location.kind === 'in_person' ? (
          <>
            <dt>{m.events_field_address()}</dt>
            <dd>{location.address}</dd>
          </>
        ) : (
          <>
            <dt>{m.events_field_url()}</dt>
            <dd>{location.url}</dd>
          </>
        )}
        <dt>{m.events_field_currency()}</dt>
        <dd>{event.currency}</dd>
      </dl>
    </section>
  )
}
