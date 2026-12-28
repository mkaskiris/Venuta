import { z } from 'zod'
import { optionalText, text } from './event-input.ts'

/** Limits shared by the schema and the Session form. */
export const sessionLimits = {
  title: 200,
  description: 3000,
  room: 120,
  day: 1000,
}

/** A clock time to the minute, `HH:mm`, as `<input type="time">` reads and writes it. */
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

/** What an owner or admin enters for a Session. Its times are in the Event's time zone. */
export const sessionInput = z
  .object({
    title: text(sessionLimits.title),
    description: optionalText(sessionLimits.description),
    day: z.number().int().min(0).max(sessionLimits.day),
    startsAt: clockTime,
    endsAt: clockTime,
    room: optionalText(sessionLimits.room),
    /** Each Performer's `id` on the Event, in the order they show. */
    performerIds: z
      .array(z.string())
      .transform((ids) => [...new Set(ids)])
      .default([]),
  })
  .refine((session) => session.endsAt !== session.startsAt, { path: ['endsAt'] })

export type SessionInput = z.output<typeof sessionInput>
