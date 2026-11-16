import { z } from 'zod'

/** Name lengths, shared by the schema and the create-Org form. */
export const orgNameLimits = { max: 100 }

/** An Org's display name: trimmed, not blank. */
export const orgName = z.string().trim().min(1).max(orgNameLimits.max)
