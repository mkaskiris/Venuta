import { isDefinedError } from '@orpc/client'
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'
import { admitsCheckIns } from '@venuta/core/rules'
import { useState } from 'react'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'
import { cacheEvent, type Event, eventQuery } from './event.queries'

/** What each control that writes an Event needs, so a page's writes take turns. */
export interface EventWriter {
  orgSlug: string
  event: Event
  version: number
  /** One of the page's writes is pending; the others wait for it. */
  writing: boolean
  onWritten: (version: number) => void
  onReloaded: (latest: Event) => void
}

/** The `writer` every control on a page passes on, and how often the page was reloaded, to key them by. */
export function useEventWriter(orgSlug: string, event: Event) {
  // What the page's next write sends. Set only by its own writes and Reload, never by a
  // background refetch, which would let a stale form overwrite another admin's change.
  const [version, setVersion] = useState(event.version)
  // A Reload remounts the writers, refilling the form and clearing their errors.
  const [reloads, setReloads] = useState(0)
  // Each write sends `version` and adopts the next only once it lands, so a second write
  // sent meanwhile would be refused as a conflict with the page's own first.
  const writing = useIsMutating({ mutationKey: orpc.event.key({ type: 'mutation' }) }) > 0
  const writer: EventWriter = {
    orgSlug,
    event,
    version,
    writing,
    onWritten: setVersion,
    onReloaded: (latest) => {
      setVersion(latest.version)
      setReloads((count) => count + 1)
    },
  }
  return { writer, reloads }
}

/** Only picks the view: the server decides what an ended Event refuses. */
export function hasEnded(event: Event) {
  return new Date(event.endsAt) <= new Date()
}

/** Only picks the view: the server decides by its own clock. */
export function checkInOpen(event: Event) {
  return admitsCheckIns(
    {
      status: event.status,
      endsAt: new Date(event.endsAt),
      inPerson: event.location.kind === 'in_person',
    },
    new Date(),
  )
}

/**
 * Why the Event takes no edits, or null when it does. Only picks the view: the server refuses an
 * edit to a Cancelled or ended Published Event.
 */
export function closedNotice(event: Event) {
  if (event.status === 'cancelled') return m.events_cancelled_error()
  if (event.status === 'published' && hasEnded(event)) return m.events_ended_error()
  return null
}

/** What a mutation that changes one setting of the Event does with its outcome. */
export function useSettingHandlers({ orgSlug, event, onWritten }: EventWriter) {
  const queryClient = useQueryClient()
  return {
    onSuccess: (saved: Event) => {
      onWritten(saved.version)
      cacheEvent(queryClient, orgSlug, saved)
    },
    onError: (error: unknown) => {
      // Refused for good, so the refetched Event swaps the control for the read-only view.
      if (isCode(error, 'EVENT_CANCELLED') || isCode(error, 'EVENT_ENDED'))
        void queryClient.invalidateQueries({
          queryKey: eventQuery(orgSlug, event.shortCode).queryKey,
        })
    },
  }
}

/** Why a setting's write was refused, with a Reload when the Event changed meanwhile. */
export function WriteRefusal<E>({
  writer: { orgSlug, event, onReloaded },
  error,
}: {
  writer: EventWriter
  error: E
}) {
  if (isConflict(error))
    return <ConflictAlert orgSlug={orgSlug} code={event.shortCode} onReloaded={onReloaded} />
  const message = errorMessage(error)
  return message ? (
    <Alert variant="destructive">
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  ) : null
}

/** Whether a write was refused because the Event changed since the page loaded it. */
export function isConflict<E>(error: E) {
  return isDefinedError(error) && error.code === 'EVENT_CONFLICT'
}

export function ConflictAlert({
  orgSlug,
  code,
  intro,
  onReloaded,
}: {
  orgSlug: string
  code: string
  /** Says which write was refused, where its control isn't on screen. */
  intro?: string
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
        {intro ? <p>{intro}</p> : null}
        <p>{reload.isError ? m.auth_something_wrong() : m.events_conflict()}</p>
        <Button variant="outline" pending={reload.isPending} onClick={() => reload.mutate()}>
          {m.events_reload()}
        </Button>
      </AlertDescription>
    </Alert>
  )
}
