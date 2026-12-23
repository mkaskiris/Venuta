import { z } from 'zod'
import { text } from './event-input.ts'

/** Limits shared by the schema and the Speaker form. */
export const speakerLimits = {
  name: 120,
  headline: 160,
  company: 120,
  bio: 3000,
}

const optionalText = (max: number) => z.string().trim().max(max).default('')

/** What an owner or admin enters for a Speaker. */
export const speakerInput = z.object({
  name: text(speakerLimits.name),
  headline: optionalText(speakerLimits.headline),
  company: optionalText(speakerLimits.company),
  bio: optionalText(speakerLimits.bio),
})

export type SpeakerInput = z.output<typeof speakerInput>
