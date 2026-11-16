import { z } from 'zod'

/** Slug lengths, shared by the schema and the create-Org form. */
export const orgSlugLimits = { min: 3, max: 48 }

/**
 * Lowercase letters and digits in groups joined by single hyphens. Unanchored,
 * so it also serves as an HTML `pattern` (which the browser anchors itself).
 */
export const orgSlugPattern = '[a-z0-9]+(?:-[a-z0-9]+)*'

/**
 * Slugs an Org can't take, because `/<slug>` is or may become an app page.
 * Keep every top-level route segment in apps/web/src/routes here. The minimum
 * length also keeps two-letter locale prefixes (`/de`) free.
 */
const reservedOrgSlugs = new Set([
  // Top-level routes today.
  'api',
  'sign-in',
  'sign-up',
  'profile',
  'forgot-password',
  'reset-password',
  'verify-email',
  'new',
  // Likely future pages and confusing names.
  'about',
  'account',
  'admin',
  'app',
  'auth',
  'dashboard',
  'docs',
  'events',
  'help',
  'home',
  'login',
  'logout',
  'orgs',
  'pricing',
  'settings',
  'sign-out',
  'static',
  'support',
  'venuta',
])

/**
 * An Org's URL name: `/<slug>`. Lowercase letters and digits in groups joined
 * by single hyphens, not a reserved word. Set at creation and never changed.
 */
export const orgSlug = z
  .string()
  .min(orgSlugLimits.min)
  .max(orgSlugLimits.max)
  .regex(new RegExp(`^${orgSlugPattern}$`))
  .refine((slug) => !reservedOrgSlugs.has(slug), { message: 'This slug is reserved' })
