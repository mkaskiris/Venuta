import { z } from 'zod'
import { optionalText, text } from './event-input.ts'

/** Limits shared by the schema and the Session form. */
export const sessionLimits = {
  title: 200,
  description: 3000,
  room: 120,
  day: 1000,
  places: 1_000_000,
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
    /** `chosen` when people choose it; `open` admits every ticket that covers its day. */
    entry: z.enum(['chosen', 'open']).default('chosen'),
    /** The most tickets that can choose it; null for no limit. An open one has none. */
    places: z.number().int().min(1).max(sessionLimits.places).nullable().default(null),
    /** Each Performer's `id` on the Event, in the order they show. */
    performerIds: z
      .array(z.string())
      .transform((ids) => [...new Set(ids)])
      .default([]),
  })
  .refine((session) => session.endsAt !== session.startsAt, { path: ['endsAt'] })
  .transform((session) => (session.entry === 'open' ? { ...session, places: null } : session))

export type SessionInput = z.output<typeof sessionInput>
