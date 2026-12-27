import { eventInput } from '@venuta/core/rules'
import { z } from 'zod'
import { instantOf, toInstant, wallClockPattern } from '#/modules/event/wall-clock'

/** A wall-clock time that exists on the calendar (no 30 February). */
export const wallClock = z
  .string()
  .regex(wallClockPattern)
  // The calendar check doesn't depend on the zone.
  .refine((value) => instantOf(value, 'UTC') !== null)

const { startsAt: _startsAt, endsAt: _endsAt, ...fields } = eventInput.shape

/**
 * An Event as the form sends it: start and end as wall-clock times in
 * `timeZone`, read as the instants core stores. The only check an Event gets:
 * core's services take the parsed result as is.
 */
export const eventFormInput = z
  .object({ ...fields, startsAt: wallClock, endsAt: wallClock })
  .transform(
    // Annotated because pipe needs the output to fit eventInput's input.
    ({ startsAt, endsAt, ...event }): z.input<typeof eventInput> => ({
      ...event,
      startsAt: toInstant(startsAt, event.timeZone),
      endsAt: toInstant(endsAt, event.timeZone),
    }),
  )
  .pipe(eventInput)

export type EventFormInput = z.input<typeof eventFormInput>
