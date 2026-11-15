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

/** What a Person may change on their own Profile. */
export const profileInput = z.object({
  name: z.string().trim().min(1).max(100),
  headline: optional(z.string().max(120)),
  company: optional(z.string().max(100)),
  avatarUrl: optional(z.url({ protocol: /^https$/ }).max(2048)),
})

export type ProfileInput = z.input<typeof profileInput>
