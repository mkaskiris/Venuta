import { z } from 'zod'
import { currency } from './currency.ts'

/** Maximum lengths, shared by the schema and the Event form. */
export const eventLimits = {
  title: 120,
  category: 60,
  description: 5000,
  venueName: 200,
  address: 500,
  url: 2048,
}

/**
 * An IANA time zone name, such as Europe/Athens, that this runtime knows.
 * `Intl` also accepts UTC offsets like +02:00, which aren't zones and don't follow DST.
 */
const timeZone = z.string().refine((zone) => {
  if (/^[+-]/.test(zone)) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
})

/** An instant from 1900 through 9000: wide enough for any Event, and within what Postgres stores. */
export const instant = z
  .date()
  .min(new Date('1900-01-01T00:00:00Z'))
  .max(new Date('9000-12-31T23:59:59.999Z'))

/** Trimmed text of 1 to `max` characters. */
export const text = (max: number) => z.string().trim().min(1).max(max)

/** Trimmed text of up to `max` characters, blank when left out. */
export const optionalText = (max: number) => z.string().trim().max(max).default('')

/** Where an Event happens: exactly one of a venue (name and free-text address) or a join link. */
const eventLocation = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('in_person'),
    venueName: text(eventLimits.venueName),
    address: text(eventLimits.address),
  }),
  z.strictObject({
    kind: z.literal('online'),
    url: z.url({ protocol: /^https$/ }).max(eventLimits.url),
  }),
])

/**
 * What an owner or admin enters for an Event. Its start and end are instants;
 * the app converts the wall-clock times entered in `timeZone` before calling.
 */
export const eventInput = z
  .object({
    title: text(eventLimits.title),
    category: z.string().trim().max(eventLimits.category).default(''),
    description: z.string().trim().max(eventLimits.description).default(''),
    startsAt: instant,
    endsAt: instant,
    timeZone,
    location: eventLocation,
    currency,
    namedTickets: z.boolean().optional(),
  })
  .refine((event) => event.endsAt > event.startsAt, { path: ['endsAt'] })
  // A past start is fine; a past end would make a Published Event uneditable from the start.
  .refine((event) => event.endsAt > new Date(), { path: ['endsAt'] })

/** An Event as `eventInput` parses it; services trust their callers to have parsed it. */
export type ValidEventInput = z.output<typeof eventInput>
export type EventLocation = z.infer<typeof eventLocation>
