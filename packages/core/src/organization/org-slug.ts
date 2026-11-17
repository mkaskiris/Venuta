import { z } from 'zod'

/** Slug lengths, shared by the schema and the create-Org form. */
export const orgSlugLimits = { min: 3, max: 48 }

/**
 * Lowercase letters and digits in groups joined by single hyphens. Unanchored,
 * so it also serves as an HTML `pattern` (which the browser anchors itself).
 */
export const orgSlugPattern = '[a-z0-9]+(?:-[a-z0-9]+)*'

/**
 * An Org's URL name: `/orgs/<slug>`. Lowercase letters and digits in groups
 * joined by single hyphens. Set at creation and never changed.
 */
export const orgSlug = z
  .string()
  .min(orgSlugLimits.min)
  .max(orgSlugLimits.max)
  .regex(new RegExp(`^${orgSlugPattern}$`))
