import { z } from 'zod'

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
export const profileLimits = { name: 100, headline: 120, company: 100, avatarUrl: 2048 }

/** What a Person may change on their own Profile. */
export const profileInput = z.object({
  name: z.string().trim().min(1).max(profileLimits.name),
  headline: optional(z.string().max(profileLimits.headline)),
  company: optional(z.string().max(profileLimits.company)),
  avatarUrl: optional(z.url({ protocol: /^https$/ }).max(profileLimits.avatarUrl)),
})

export type ProfileInput = z.input<typeof profileInput>
