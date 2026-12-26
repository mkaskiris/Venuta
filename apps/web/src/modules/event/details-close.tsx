import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { detailsCloseDays, detailsDayPassed, detailsLastDay } from '@venuta/core/rules'
import { useState } from 'react'
import { TextField } from '#/components/text-field'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import { type Event, questionsQuery } from '#/modules/event/event.queries'
import {
  type EventWriter,
  hasEnded,
  useSettingHandlers,
  WriteRefusal,
} from '#/modules/event/event-writer'
import { formatDay } from '#/modules/event/wall-clock'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/** When attendee details close, on an Event that asks for any. */
export function DetailsClose({ writer, readOnly }: { writer: EventWriter; readOnly: boolean }) {
  const { orgSlug, event } = writer
  const { data: questions } = useSuspenseQuery(questionsQuery(orgSlug, event.shortCode))
  // One already set shows alone too, or nobody could clear it.
  if (!event.namedTickets && !questions.length && event.detailsCloseDaysBefore === null) return null
  return (
    <Card size="compact">
      <CardHeader>
        <CardTitle as="h2">{m.details_close_title()}</CardTitle>
        <CardDescription>{m.details_close_description()}</CardDescription>
      </CardHeader>
      <CardContent className="text-sm">
        {readOnly ? (
          <p>{closing(event, event.detailsCloseDaysBefore)}</p>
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

function DaysForm(writer: EventWriter) {
  const { orgSlug, event, version, writing } = writer
  const [typed, setTyped] = useState(String(event.detailsCloseDaysBefore ?? ''))
  const [checked, setChecked] = useState(false)
  const save = useMutation(orpc.event.setDetailsClose.mutationOptions(useSettingHandlers(writer)))
  const days = parseDays(typed)
  return (
    <form
      noValidate
      className="max-w-md space-y-4"
      onSubmit={(submit) => {
        submit.preventDefault()
        if (writing) return
        setChecked(true)
        if (days !== undefined)
          save.mutate({ orgSlug, code: event.shortCode, version, daysBefore: days })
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
      <WriteRefusal writer={writer} error={save.error} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" pending={writing}>
          {save.isPending ? m.events_saving() : m.events_save()}
        </Button>
        <output>{save.isSuccess ? m.events_saved() : null}</output>
      </div>
    </form>
  )
}
