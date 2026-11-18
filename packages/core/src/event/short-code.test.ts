import { describe, expect, it } from 'vitest'
import { eventSlug, newShortCode, shortCodeOf } from './short-code.ts'

describe('newShortCode', () => {
  it('is 8 lowercase letters and digits without lookalikes (no i, l, o, 0, 1)', () => {
    for (let i = 0; i < 200; i++) {
      expect(newShortCode()).toMatch(/^[abcdefghjkmnpqrstuvwxyz23456789]{8}$/)
    }
  })

  it('differs from one call to the next', () => {
    expect(new Set(Array.from({ length: 100 }, newShortCode)).size).toBe(100)
  })
})

describe('eventSlug', () => {
  it.each([
    ['Tech Summit 2026', 'tech-summit-2026-ab23cd45'],
    ['  Café & Code: Meetup!  ', 'caf-code-meetup-ab23cd45'],
    ['---', 'ab23cd45'],
    ['a'.repeat(70), `${'a'.repeat(60)}-ab23cd45`],
    [`${'a'.repeat(59)} b`, `${'a'.repeat(59)}-ab23cd45`],
  ])('builds %j into %s', (title, slug) => {
    expect(eventSlug(title, 'ab23cd45')).toBe(slug)
  })
})

describe('shortCodeOf', () => {
  it.each([
    ['tech-summit-2026-ab23cd45', 'ab23cd45'],
    ['ab23cd45', 'ab23cd45'],
    ['an-old-title-ab23cd45', 'ab23cd45'],
  ])('reads the code from %s', (slug, code) => {
    expect(shortCodeOf(slug)).toBe(code)
  })

  it.each([
    ['a code with a lookalike', 'summit-ab23cd4l'],
    ['a code that is too short', 'summit-ab23cd4'],
    ['a code that is too long', 'summit-ab23cd456'],
    ['uppercase letters', 'summit-AB23CD45'],
    ['nothing after the last hyphen', 'summit-'],
    ['an empty slug', ''],
  ])('finds no code in a slug with %s', (_, slug) => {
    expect(shortCodeOf(slug)).toBeUndefined()
  })
})
