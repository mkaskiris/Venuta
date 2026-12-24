import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { shortCodeOf } from '@venuta/core/rules'
import { errorMessage } from '#/lib/orpc-errors'
import { CoverImage } from '#/modules/event/cover-image'
import { type Event, sessionsQuery } from '#/modules/event/event.queries'
import { EventForm, matchesInput } from '#/modules/event/event-form'
import { useEventWorkspace } from '#/modules/event/event-workspace'
import { ConflictAlert, isConflict } from '#/modules/event/event-writer'
import { formatInZone } from '#/modules/event/wall-clock'
import { useAccountCurrency } from '#/modules/organization/payment-account.queries'
import { m } from '#/paraglide/messages'

/** An Event's details: a form for owners and admins while it takes edits, read-only otherwise. */
export const Route = createFileRoute('/orgs/$orgSlug_/events/$slug/details')({
  ssr: 'data-only',
  loader: async ({ context, params: { orgSlug, slug } }) => {
    const code = shortCodeOf(slug)
    // Never throws: the workspace's loader answers for a missing Event or a signed-out visitor.
    if (code) await context.queryClient.prefetchQuery(sessionsQuery(orgSlug, code))
  },
  component: Details,
})

function Details() {
  const { writer, details, readOnly } = useEventWorkspace()
  return readOnly ? (
    <EventDetails event={writer.event} notice={readOnly} />
  ) : (
    <EditEvent writer={writer} details={details} />
  )
}

function EditEvent({
  writer: { orgSlug, event, writing, onReloaded },
  details: { draft, update },
}: Pick<ReturnType<typeof useEventWorkspace>, 'writer' | 'details'>) {
  const accountCurrency = useAccountCurrency(orgSlug)
  const { data: sessions } = useQuery(sessionsQuery(orgSlug, event.shortCode))

  return (
    <section className="space-y-4">
      <h2 className="text-2xl">{m.events_edit_title()}</h2>
      <div className="max-w-3xl">
        <EventForm
          draft={draft}
          submitLabel={m.events_save()}
          pendingLabel={m.events_saving()}
          pending={update.isPending}
          disabled={writing}
          error={isConflict(update.error) ? null : errorMessage(update.error)}
          registeredCount={event.registeredCount}
          hasAgenda={Boolean(sessions?.length)}
          accountCurrency={accountCurrency}
          currencyLocked={event.hasOrders}
        />
      </div>
      {isConflict(update.error) ? (
        <ConflictAlert orgSlug={orgSlug} code={event.shortCode} onReloaded={onReloaded} />
      ) : null}
      {update.isSuccess ? (
        <draft.form.Subscribe
          selector={({ values }) =>
            matchesInput(values, draft.defaultCurrency, update.variables.event)
          }
        >
          {(saved) =>
            saved ? (
              <output className="block text-sm text-muted-foreground">{m.events_saved()}</output>
            ) : null
          }
        </draft.form.Subscribe>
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
