import { describe, expect, it } from 'vitest'
import { orgSlug } from './org-slug.ts'

describe('orgSlug', () => {
  it.each([
    'acme',
    'acme-events',
    'web3-summit-2026',
    'a1b',
    'a'.repeat(48),
  ])('accepts %s', (slug) => {
    expect(orgSlug.parse(slug)).toBe(slug)
  })

  it.each([
    ['uppercase letters', 'Acme'],
    ['spaces', 'acme events'],
    ['a leading hyphen', '-acme'],
    ['a trailing hyphen', 'acme-'],
    ['two hyphens in a row', 'acme--events'],
    ['an underscore', 'acme_events'],
    ['a dot', 'acme.events'],
    ['a slash', 'acme/events'],
    ['an accented letter', 'café'],
    ['fewer than 3 characters', 'ab'],
    ['more than 48 characters', 'a'.repeat(49)],
    ['an empty string', ''],
  ])('rejects a slug with %s', (_, slug) => {
    expect(orgSlug.safeParse(slug).success).toBe(false)
  })

  // Every top-level app route, so an Org's page can never shadow one.
  it.each([
    'api',
    'sign-in',
    'sign-up',
    'profile',
    'forgot-password',
    'reset-password',
    'verify-email',
    'new',
    'settings',
    'admin',
    'app',
  ])('rejects the reserved word %s', (slug) => {
    expect(orgSlug.safeParse(slug).success).toBe(false)
  })
})
