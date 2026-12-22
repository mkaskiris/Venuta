import { useMutation, useQueryClient } from '@tanstack/react-query'
import { nextStatus } from '@venuta/core/rules'
import { ConfirmCancel } from '#/components/confirm-cancel'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { errorMessage } from '#/lib/orpc-errors'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'
import { cacheEvent, invalidateEventSeats, ticketTypesQuery } from './event.queries'
import { ConflictAlert, type EventWriter, isConflict } from './event-writer'

/** Publishes a Draft Event, moves a Published one back to Draft, or cancels it before it starts. */
export function EventStatusActions(props: EventWriter) {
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
