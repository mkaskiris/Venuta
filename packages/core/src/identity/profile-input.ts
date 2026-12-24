import { z } from 'zod'

/** An optional text field: trimmed, and blank becomes null. */
function optional(schema: z.ZodType<string, string>) {
  return z
    .string()
    .trim()
    .transform((value) => value || null)
    .pipe(schema.nullable())
    .nullable()
}

/** Maximum lengths, shared by the schema and the Profile form. */
export const profileLimits = {
  name: 100,
  headline: 120,
  company: 100,
}

const name = z.string().trim().min(1).max(profileLimits.name)

/** What a Person may change on their own Profile. A field left out stays as it is. */
export const profileInput = z.object({
  name: name.exactOptional(),
  headline: optional(z.string().max(profileLimits.headline)).exactOptional(),
  company: optional(z.string().max(profileLimits.company)).exactOptional(),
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
 * becomes the email's local part, a long one is cut.
 */
export function startingProfile(person: { name: string; email: string }) {
  const localPart = person.email.split('@')[0] ?? ''
  const name = cap(person.name, profileLimits.name) || cap(localPart, profileLimits.name)
  return { name }
}

export type ProfileInput = z.input<typeof profileInput>
