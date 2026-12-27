import { z } from 'zod'

/** Postgres refuses a text parameter holding this character. */
const cursorText = z.string().refine((text) => !text.includes('\0'))

/** A real date with the database's microseconds, in UTC. Postgres has no year 0. */
const cursorDate = z.iso.datetime({ precision: 6 }).refine((date) => !date.startsWith('0000'))

const cursorBy = (sortValue: z.ZodType<string, string>) =>
  z
    .string()
    .transform((text, context): unknown => {
      try {
        return JSON.parse(text)
      } catch {
        context.addIssue('Not a cursor')
        return z.NEVER
      }
    })
    .pipe(z.tuple([sortValue, cursorText]))

const pageBy = (sortValue: z.ZodType<string, string>) =>
  z.object({
    cursor: cursorBy(sortValue).optional(),
    limit: z.number().int().min(1).max(50).default(20),
  })

/** Which page of a list sorted by a date to read: after `cursor` (from the last page), `limit` at most. */
export const pageByDate = pageBy(cursorDate)

export const pageByName = pageBy(cursorText)

export type PageInput = z.infer<typeof pageByDate>

/** A list's search text: long enough for a whole email address. */
export const searchLimits = { text: 254 } as const

export const searchInput = z.string().max(searchLimits.text)
