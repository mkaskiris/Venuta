import { z } from 'zod'
import { imageUrl, imageUrlLimits } from '../image-url.ts'

/** An optional text field: trimmed, and blank or missing becomes null. */
function optional(schema: z.ZodType<string, string>) {
  return z
    .string()
    .trim()
    .transform((value) => value || null)
    .pipe(schema.nullable())
    .nullish()
    .transform((value) => value ?? null)
}

/** Maximum lengths, shared by the schema and the Profile form. */
export const profileLimits = {
  name: 100,
  headline: 120,
  company: 100,
  avatarUrl: imageUrlLimits.max,
}

const name = z.string().trim().min(1).max(profileLimits.name)
const avatarUrl = optional(imageUrl)

/** What a Person may change on their own Profile. */
export const profileInput = z.object({
  name,
  headline: optional(z.string().max(profileLimits.headline)),
  company: optional(z.string().max(profileLimits.company)),
  avatarUrl,
})

/** Trims `text` and cuts it to `max` characters, without splitting a character in two. */
function cap(text: string, max: number) {
  return text
    .trim()
    .slice(0, max)
    .replace(/[\uD800-\uDBFF]$/, '')
    .trim()
}

/**
 * A new Person's Profile values, cleaned to the Profile's rules from what they
 * signed up with. Never fails, so sign-up never rejects a name: a blank name
 * becomes the email's local part, a long one is cut, a bad photo is dropped.
 */
export function startingProfile(person: { name: string; email: string; image?: string | null }) {
  const localPart = person.email.split('@')[0] ?? ''
  const name = cap(person.name, profileLimits.name) || cap(localPart, profileLimits.name)
  return { name, avatarUrl: avatarUrl.catch(null).parse(person.image) }
}

export type ProfileInput = z.input<typeof profileInput>
