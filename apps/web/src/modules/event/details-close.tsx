import { useMutation, useQueryClient } from '@tanstack/react-query'
import { detailsCloseDays, detailsDayPassed, detailsLastDay } from '@venuta/core/rules'
import { useState } from 'react'
import { TextField } from '#/components/text-field'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import { cacheEvent, type Event, eventQuery } from '#/modules/event/event.queries'
import { ConflictAlert, type EventWriter, hasEnded, isConflict } from '#/modules/event/event-writer'
import { formatDay } from '#/modules/event/wall-clock'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

export function DetailsClose({ writer, readOnly }: { writer: EventWriter; readOnly: boolean }) {
  return (
    <Card size="compact">
      <CardHeader>
        <CardTitle as="h2">{m.details_close_title()}</CardTitle>
        <CardDescription>{m.details_close_description()}</CardDescription>
      </CardHeader>
      <CardContent className="text-sm">
        {readOnly ? (
          <p>{closing(writer.event, writer.event.detailsCloseDaysBefore)}</p>
        ) : (
          <DaysForm {...writer} />
        )}
      </CardContent>
    </Card>
  )
}

/** When the Event's details close with `days`, which may not be saved yet. */
function closing(event: Event, days: number | null) {
  const chosen = { ...event, detailsCloseDaysBefore: days }
  const lastDay = detailsLastDay(chosen)
  if (lastDay === null)
    return hasEnded(event) ? m.details_close_event_ended() : m.details_close_event_ends()
  const day = formatDay(lastDay, 'long')
  if (!detailsDayPassed(chosen, new Date())) return m.details_close_day({ day })
  return days === event.detailsCloseDaysBefore
    ? m.details_close_day_passed({ day })
    : m.details_close_at_once({ day })
}

/** The days as typed: null when left blank, undefined when they aren't a number the server takes. */
function parseDays(typed: string) {
  const text = typed.trim()
  return detailsCloseDays.safeParse(text ? Number(text) : null).data
}

function DaysForm({ orgSlug, event, version, writing, onWritten, onReloaded }: EventWriter) {
  const queryClient = useQueryClient()
  const code = event.shortCode
  const [typed, setTyped] = useState(String(event.detailsCloseDaysBefore ?? ''))
  const [checked, setChecked] = useState(false)
  const save = useMutation(
    orpc.event.setDetailsClose.mutationOptions({
      onSuccess: (saved) => {
        onWritten(saved.version)
        cacheEvent(queryClient, orgSlug, saved)
      },
      onError: (error) => {
        // Refused for good, so the refetched Event swaps the form for the read-only view.
        if (isCode(error, 'EVENT_CANCELLED') || isCode(error, 'EVENT_ENDED'))
          void queryClient.invalidateQueries({ queryKey: eventQuery(orgSlug, code).queryKey })
      },
    }),
  )
  const days = parseDays(typed)
  const error = errorMessage(save.error)
  return (
    <form
      noValidate
      className="max-w-md space-y-4"
      onSubmit={(submit) => {
        submit.preventDefault()
        if (writing) return
        setChecked(true)
        if (days !== undefined) save.mutate({ orgSlug, code, version, daysBefore: days })
      }}
    >
      <TextField
        name="details-close-days"
        label={m.details_close_days()}
        hint={days === undefined ? undefined : closing(event, days)}
        error={checked && days === undefined ? m.details_close_days_invalid() : null}
        // Not type="number": it reads a mistyped "7e" as blank, which would clear the setting.
        inputMode="numeric"
        autoComplete="off"
        readOnly={save.isPending}
        value={typed}
        onChange={(change) => {
          setTyped(change.target.value)
          save.reset()
        }}
      />
      {isConflict(save.error) ? (
        <ConflictAlert orgSlug={orgSlug} code={code} onReloaded={onReloaded} />
      ) : error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" pending={writing}>
          {save.isPending ? m.events_saving() : m.events_save()}
        </Button>
        <output>{save.isSuccess ? m.events_saved() : null}</output>
      </div>
    </form>
  )
}
