import { isDefinedError } from '@orpc/client'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, notFound, redirect, useNavigate } from '@tanstack/react-router'
import { nextStatus, shortCodeOf } from '@venuta/core/rules'
import { CalendarDays, ExternalLink, Images, MapPin, Video } from 'lucide-react'
import { canManageEvents } from '#/auth/roles'
import { ConfirmCancel } from '#/components/confirm-cancel'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { StubPanel } from '#/components/ui/card'
import { PosterHeadline } from '#/components/ui/poster-headline'
import { StatusText } from '#/components/ui/status-text'
import { errorMessage, notFoundIfMissing } from '#/lib/orpc-errors'
import { AttendeeList } from '#/modules/event/attendee-list'
import {
  cacheEvent,
  type Event,
  eventQuery,
  invalidateEventSeats,
  ticketTypesQuery,
} from '#/modules/event/event.queries'
import { CoverImage, EventCover } from '#/modules/event/event-cover'
import { EventForm, eventValues } from '#/modules/event/event-form'
import { EventNotFound } from '#/modules/event/event-not-found'
import {
  ConflictAlert,
  closedNotice,
  type EventWriter,
  isConflict,
  useEventWriter,
} from '#/modules/event/event-writer'
import { TicketTypes } from '#/modules/event/ticket-types'
import { formatInZone } from '#/modules/event/wall-clock'
import { loadMembership } from '#/modules/organization/org-guard'
import { useAccountCurrency } from '#/modules/organization/payment-account.queries'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'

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
    const [event] = await Promise.all([
      context.queryClient.fetchQuery(eventQuery(orgSlug, code)).catch(notFoundIfMissing),
      context.queryClient.ensureQueryData(ticketTypesQuery(orgSlug, code)).catch(notFoundIfMissing),
    ])
    if (event.slug !== slug) {
      throw redirect({
        to: '/orgs/$orgSlug/events/$slug',
        params: { orgSlug, slug: event.slug },
        replace: true,
      })
    }
  },
  component: ManageEvent,
  notFoundComponent: () => <EventNotFound orgSlug={Route.useParams().orgSlug} />,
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
  const { writer, reloads } = useEventWriter(orgSlug, event)
  const closed = closedNotice(event)

  const manager = canManageEvents(org.role)
  const editable = manager && !closed
  const { location, timeZone } = event
  const start = new Date(event.startsAt)

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-8">
      <header className="flex flex-col justify-between gap-4 border-b pb-5 lg:flex-row lg:items-center">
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
        <div className="flex flex-wrap items-center gap-2 lg:max-w-md lg:justify-end">
          {event.status !== 'draft' ? (
            <Button asChild variant="outline">
              <Link to="/events/$slug" params={{ slug: event.slug }}>
                {m.events_public_link()}
                <ExternalLink aria-hidden />
              </Link>
            </Button>
          ) : null}
          {editable ? (
            <Button asChild variant="outline">
              <Link to="/orgs/$orgSlug/events/$slug/media" params={{ orgSlug, slug: event.slug }}>
                <Images aria-hidden />
                {m.events_media_title()}
              </Link>
            </Button>
          ) : null}
          {manager ? <EventStatusActions key={`status-${reloads}`} {...writer} /> : null}
        </div>
      </header>
      {editable ? null : <EventDetails event={event} notice={closed ?? m.events_read_only()} />}
      <TicketTypes orgSlug={orgSlug} event={event} canManage={editable} />
      <AttendeeList orgSlug={orgSlug} event={event} canCancel={manager} />
      {editable ? (
        <section className="space-y-4 border-t pt-5">
          <h2 className="text-2xl">{m.events_media_title()}</h2>
          <EventCover key={`cover-${reloads}`} {...writer} />
        </section>
      ) : null}
      {editable ? <EditEvent key={`edit-${reloads}`} {...writer} /> : null}
      <Link to="/orgs/$orgSlug/events" params={{ orgSlug }} className="block text-sm underline">
        {m.events_back()}
      </Link>
    </main>
  )
}

function EditEvent({ orgSlug, event, version, writing, onWritten, onReloaded }: EventWriter) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const accountCurrency = useAccountCurrency(orgSlug)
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
    <section className="space-y-4 border-t pt-5">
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
