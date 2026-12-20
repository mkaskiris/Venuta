import { describe, expect, it } from 'vitest'
import { profileInput, startingProfile } from './profile-input.ts'

const valid = {
  name: 'Grace Hopper',
  headline: 'Rear admiral',
  company: 'US Navy',
}

describe('profileInput', () => {
  it('accepts a complete Profile, trimming the name', () => {
    expect(profileInput.parse({ ...valid, name: '  Grace Hopper  ' })).toEqual(valid)
  })

  it.each([
    ['empty', ''],
    ['missing', undefined],
  ])('turns a %s optional field into null', (_, blank) => {
    expect(profileInput.parse({ name: 'Grace', headline: blank, company: blank })).toEqual({
      name: 'Grace',
      headline: null,
      company: null,
    })
  })

  it('turns a whitespace-only optional field into null', () => {
    expect(profileInput.parse({ name: 'Grace', headline: '   ' }).headline).toBeNull()
  })

  it.each([
    ['a blank name', { name: '   ' }, 'name'],
    ['a name over 100 characters', { name: 'a'.repeat(101) }, 'name'],
    ['a headline over 120 characters', { headline: 'a'.repeat(121) }, 'headline'],
    ['a company over 100 characters', { company: 'a'.repeat(101) }, 'company'],
  ])('rejects %s', (_, change, field) => {
    const result = profileInput.safeParse({ ...valid, ...change })
    expect(result.success).toBe(false)
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual([field])
  })

  it('accepts the longest allowed values', () => {
    const longest = {
      name: 'a'.repeat(100),
      headline: 'a'.repeat(120),
      company: 'a'.repeat(100),
    }
    expect(profileInput.parse(longest)).toEqual(longest)
  })
})

describe('startingProfile', () => {
  const email = 'grace@example.com'

  it("starts with the Person's trimmed name and ignores their sign-up image", () => {
    const person = { name: '  Grace Hopper ', email, image: 'https://example.com/grace.png' }
    expect(startingProfile(person)).toEqual({ name: 'Grace Hopper' })
  })

  it.each([
    ['empty', ''],
    ['whitespace-only', '   '],
  ])("uses the email's local part for a name that is %s", (_, name) => {
    expect(startingProfile({ name, email: 'Grace.H@example.com' }).name).toBe('Grace.H')
  })

  it.each([
    ['a name', { name: 'a'.repeat(101), email }],
    ["an email's local part", { name: ' ', email: `${'a'.repeat(101)}@example.com` }],
  ])('cuts %s over 100 characters to 100', (_, person) => {
    expect(startingProfile(person).name).toBe('a'.repeat(100))
  })

  it('trims a name that ends in a space once cut to 100 characters', () => {
    expect(startingProfile({ name: `${'a'.repeat(99)} b`, email }).name).toBe('a'.repeat(99))
  })

  it("doesn't cut a character in half", () => {
    expect(startingProfile({ name: `${'a'.repeat(99)}😀`, email }).name).toBe('a'.repeat(99))
  })
})
