import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { StatusTarget } from '@venuta/core/rules'
import {
  ArrowLeft,
  CalendarDays,
  CircleX,
  ExternalLink,
  Eye,
  MapPin,
  Undo2,
  Video,
} from 'lucide-react'
import { type Ref, useState } from 'react'
import { ConfirmCancelDialog } from '#/components/confirm-cancel'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Headline } from '#/components/ui/headline'
import { Menu, MenuItem } from '#/components/ui/menu'
import { StatusText } from '#/components/ui/status-text'
import { errorMessage } from '#/lib/orpc-errors'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'
import { DateTile } from './date-tile'
import { cacheEvent, invalidateEventSeats, ticketTypesQuery } from './event.queries'
import { ConflictAlert, type EventWriter, hasEnded, isConflict } from './event-writer'
import { formatInZone, hasPassed } from './wall-clock'

/**
 * The same on every section of an Event's workspace: which Event it is, its public page and, for
 * owners and admins, its status. A refused status change shows below it.
 */
export function EventHeader({
  manager,
  titleRef,
  ...writer
}: EventWriter & { manager: boolean; titleRef: Ref<HTMLHeadingElement> }) {
  const { orgSlug, event, version, writing, onWritten, onReloaded } = writer
  const queryClient = useQueryClient()
  const change = useMutation(
    orpc.event.changeStatus.mutationOptions({
      onSuccess: (changed) => {
        onWritten(changed.version)
        cacheEvent(queryClient, orgSlug, changed)
      },
    }),
  )
  const changeTo = (status: StatusTarget) =>
    change.mutate({ orgSlug, code: event.shortCode, version, status })
  const draft = event.status === 'draft'
  // Only picks the view: the server refuses to publish an ended Draft.
  const endedDraft = draft && hasEnded(event)
  const draftNote = endedDraft
    ? m.events_draft_ended()
    : draft && manager
      ? m.events_draft_hint()
      : null
  // Cancelled is final, so a refused change no longer matters.
  const refusal = event.status === 'cancelled' ? null : change.error

  return (
    <>
      <header className="flex flex-wrap items-start gap-x-4 gap-y-3 sm:items-center lg:flex-nowrap">
        <DateTile size="lg" startsAt={event.startsAt} timeZone={event.timeZone} />
        <EventIdentity orgSlug={orgSlug} event={event} titleRef={titleRef} note={draftNote} />
        <div className="flex w-full items-center gap-2 *:data-[slot=button]:not-data-[size=icon]:flex-1 lg:w-auto">
          {draft ? (
            <Button asChild variant="outline">
              <Link to="/orgs/$orgSlug/events/$slug/preview" params={{ orgSlug, slug: event.slug }}>
                <Eye aria-hidden />
                {m.events_preview_link()}
              </Link>
            </Button>
          ) : (
            <Button asChild variant="outline">
              <Link to="/events/$slug" params={{ slug: event.slug }}>
                <ExternalLink aria-hidden />
                {m.events_public_link()}
              </Link>
            </Button>
          )}
          {manager && draft && !endedDraft ? (
            <Button pending={writing} onClick={() => changeTo('published')}>
              {change.isPending ? m.events_publishing() : m.events_publish()}
            </Button>
          ) : null}
          {manager && event.status === 'published' ? (
            <PublishedMenu
              {...writer}
              moving={change.isPending}
              onMoveToDraft={() => changeTo('draft')}
            />
          ) : null}
        </div>
      </header>
      {isConflict(refusal) ? (
        <ConflictAlert orgSlug={orgSlug} code={event.shortCode} onReloaded={onReloaded} />
      ) : refusal ? (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage(refusal)}</AlertDescription>
        </Alert>
      ) : null}
    </>
  )
}

function EventIdentity({
  orgSlug,
  event,
  titleRef,
  note,
}: Pick<EventWriter, 'orgSlug' | 'event'> & {
  titleRef: Ref<HTMLHeadingElement>
  note: string | null
}) {
  const { location } = event
  return (
    <div className="min-w-0 flex-1">
      <Link
        to="/orgs/$orgSlug/events"
        params={{ orgSlug }}
        aria-label={m.events_back()}
        className="-my-2 inline-flex min-h-11 items-center gap-1.5 text-sm text-muted-foreground no-underline hover:text-foreground"
      >
        <ArrowLeft aria-hidden className="size-4" />
        {m.org_events_link()}
      </Link>
      <Headline size="compact" ref={titleRef} tabIndex={-1} className="outline-none">
        {event.title}
      </Headline>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-muted-foreground">
        <StatusText variant={event.status} />
        <time className="flex items-center gap-1.5" dateTime={event.startsAt.toISOString()}>
          <CalendarDays aria-hidden className="size-4 shrink-0" />
          {formatInZone(event.startsAt, event.timeZone)}
        </time>
        <span className="flex min-w-0 items-center gap-1.5 wrap-anywhere">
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
      {note ? <p className="mt-2 text-sm text-muted-foreground">{note}</p> : null}
    </div>
  )
}

/** Moves a Published Event back to Draft, or cancels it before it starts. */
function PublishedMenu({
  moving,
  onMoveToDraft,
  ...writer
}: EventWriter & { moving: boolean; onMoveToDraft: () => void }) {
  const { event, writing } = writer
  const [cancelling, setCancelling] = useState(false)
  // Only hides the action: the server refuses a cancel once the Event starts.
  const started = hasPassed(event.startsAt)

  return (
    <>
      <Menu
        label={m.menu_label({ name: event.title })}
        pendingLabel={moving && m.events_moving_to_draft()}
      >
        <MenuItem disabled={writing} onSelect={onMoveToDraft}>
          <Undo2 aria-hidden />
          {m.events_move_to_draft()}
        </MenuItem>
        {started ? null : (
          <MenuItem variant="destructive" disabled={writing} onSelect={() => setCancelling(true)}>
            <CircleX aria-hidden />
            {m.events_cancel()}
          </MenuItem>
        )}
      </Menu>
      <CancelEvent {...writer} open={cancelling} onOpenChange={setCancelling} />
    </>
  )
}

/** Cancels the Event, and with it every active Registration, once the organizer confirms. */
function CancelEvent({
  orgSlug,
  event,
  version,
  onWritten,
  onReloaded,
  open,
  onOpenChange,
}: EventWriter & { open: boolean; onOpenChange: (open: boolean) => void }) {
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
    <ConfirmCancelDialog
      open={open}
      onOpenChange={onOpenChange}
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
