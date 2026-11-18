import { z } from 'zod'

/** Maximum lengths and capacity, shared by the schema and the Event form. */
export const eventLimits = {
  title: 120,
  description: 5000,
  venueName: 200,
  address: 500,
  url: 2048,
  capacity: 1_000_000,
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

const text = (max: number) => z.string().trim().min(1).max(max)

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
    description: z.string().trim().max(eventLimits.description).default(''),
    startsAt: z.date(),
    endsAt: z.date(),
    timeZone,
    location: eventLocation,
    /** The most Registrations the Event takes; null for no limit. */
    capacity: z.number().int().min(1).max(eventLimits.capacity).nullable(),
  })
  .refine((event) => event.endsAt > event.startsAt, { path: ['endsAt'] })

/** An Event as `eventInput` parses it; services trust their callers to have parsed it. */
export type ValidEventInput = z.output<typeof eventInput>
export type EventLocation = z.infer<typeof eventLocation>
