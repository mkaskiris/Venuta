import { z } from 'zod'

/** Which page of a list to read: after `cursor` (from the last page), `limit` at most. */
export const pageInput = z.object({
  cursor: z.string().min(1).optional(),
  limit: z.number().int().min(1).max(50).default(20),
})

export type PageInput = z.infer<typeof pageInput>
