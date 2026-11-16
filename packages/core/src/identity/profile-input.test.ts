import { describe, expect, it } from 'vitest'
import { profileInput, startingProfile } from './profile-input.ts'

const valid = {
  name: 'Grace Hopper',
  headline: 'Rear admiral',
  company: 'US Navy',
  avatarUrl: 'https://example.com/grace.png',
}

describe('profileInput', () => {
  it('accepts a complete Profile, trimming the name', () => {
    expect(profileInput.parse({ ...valid, name: '  Grace Hopper  ' })).toEqual(valid)
  })

  it.each([
    ['empty', ''],
    ['missing', undefined],
  ])('turns a %s optional field into null', (_, blank) => {
    expect(
      profileInput.parse({ name: 'Grace', headline: blank, company: blank, avatarUrl: blank }),
    ).toEqual({ name: 'Grace', headline: null, company: null, avatarUrl: null })
  })

  it('turns a whitespace-only optional field into null', () => {
    expect(profileInput.parse({ name: 'Grace', headline: '   ' }).headline).toBeNull()
  })

  it.each([
    ['a blank name', { name: '   ' }, 'name'],
    ['a name over 100 characters', { name: 'a'.repeat(101) }, 'name'],
    ['a headline over 120 characters', { headline: 'a'.repeat(121) }, 'headline'],
    ['a company over 100 characters', { company: 'a'.repeat(101) }, 'company'],
    ['an avatar that is not a URL', { avatarUrl: 'grace.png' }, 'avatarUrl'],
    ['a javascript: avatar URL', { avatarUrl: 'javascript:alert(1)' }, 'avatarUrl'],
    [
      'an avatar URL over 2048 characters',
      { avatarUrl: `https://example.com/${'a'.repeat(2029)}` },
      'avatarUrl',
    ],
  ])('rejects %s', (_, change, field) => {
    const result = profileInput.safeParse({ ...valid, ...change })
    expect(result.success).toBe(false)
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual([field])
  })

  it('accepts an http avatar URL', () => {
    const avatarUrl = 'http://localhost:9000/avatars/grace.png'
    expect(profileInput.parse({ ...valid, avatarUrl }).avatarUrl).toBe(avatarUrl)
  })

  it('accepts the longest allowed values', () => {
    const longest = {
      name: 'a'.repeat(100),
      headline: 'a'.repeat(120),
      company: 'a'.repeat(100),
      avatarUrl: `https://example.com/${'a'.repeat(2028)}`,
    }
    expect(profileInput.parse(longest)).toEqual(longest)
  })
})

describe('startingProfile', () => {
  const email = 'grace@example.com'

  it("starts the Profile from the Person's trimmed name and photo", () => {
    expect(startingProfile({ name: '  Grace Hopper ', email, image: valid.avatarUrl })).toEqual({
      name: 'Grace Hopper',
      avatarUrl: valid.avatarUrl,
    })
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

  it('keeps an http photo', () => {
    const image = 'http://localhost:9000/avatars/grace.png'
    expect(startingProfile({ name: 'Grace', email, image }).avatarUrl).toBe(image)
  })

  it.each([
    ['missing', undefined],
    ['null', null],
    ['not a URL', 'grace.png'],
    ['a javascript: URL', 'javascript:alert(1)'],
    ['over 2048 characters', `https://example.com/${'a'.repeat(2029)}`],
  ])('starts without a photo when it is %s', (_, image) => {
    expect(startingProfile({ name: 'Grace', email, image }).avatarUrl).toBeNull()
  })
})
