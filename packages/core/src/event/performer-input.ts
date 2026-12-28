import { z } from 'zod'
import { optionalText, text } from './event-input.ts'

/** What a Performer does at the Event, which people read as their role. Not a Member's role. */
export const performerKinds = ['speaker', 'instructor', 'host', 'artist'] as const

export type PerformerKind = (typeof performerKinds)[number]

/** Limits shared by the schema and the Performer form. */
export const performerLimits = {
  name: 120,
  headline: 160,
  company: 120,
  bio: 3000,
}

/** What an owner or admin enters for a Performer. */
export const performerInput = z.object({
  kind: z.enum(performerKinds),
  name: text(performerLimits.name),
  headline: optionalText(performerLimits.headline),
  company: optionalText(performerLimits.company),
  bio: optionalText(performerLimits.bio),
})

export type PerformerInput = z.output<typeof performerInput>
