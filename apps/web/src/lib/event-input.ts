import { type EventInput, eventInput } from '@venuta/core'
import { Temporal } from 'temporal-polyfill'
import { z } from 'zod'
import { toInstant, wallClockPattern } from '#/lib/wall-clock'

/** A wall-clock time that exists on the calendar (no 30 February). */
const wallClock = z
  .string()
  .regex(wallClockPattern)
  .refine((value) => {
    try {
      Temporal.PlainDateTime.from(value, { overflow: 'reject' })
      return true
    } catch {
      return false
    }
  })

const { startsAt: _startsAt, endsAt: _endsAt, ...fields } = eventInput.shape

/**
 * An Event as the form sends it: start and end as wall-clock times in
 * `timeZone`, read as the instants core stores. Validates as core does, so a
 * bad Event is refused as BAD_REQUEST before it reaches core.
 */
export const eventFormInput = z
  .object({ ...fields, startsAt: wallClock, endsAt: wallClock })
  .transform(
    ({ startsAt, endsAt, ...event }): EventInput => ({
      ...event,
      startsAt: toInstant(startsAt, event.timeZone),
      endsAt: toInstant(endsAt, event.timeZone),
    }),
  )
  .pipe(eventInput)

export type EventFormInput = z.input<typeof eventFormInput>
