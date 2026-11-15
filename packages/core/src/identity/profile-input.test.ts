import { describe, expect, it } from 'vitest'
import { newPerson, profileInput } from './profile-input.ts'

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
    ['an http avatar URL', { avatarUrl: 'http://example.com/grace.png' }, 'avatarUrl'],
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

describe('newPerson', () => {
  it('trims the name and keeps an https photo', () => {
    expect(newPerson.parse({ name: '  Grace  ', image: valid.avatarUrl })).toEqual({
      name: 'Grace',
      image: valid.avatarUrl,
    })
  })

  it.each([
    ['missing', undefined],
    ['null', null],
    ['an http URL', 'http://example.com/grace.png'],
    ['not a URL', 'grace.png'],
    ['over 2048 characters', `https://example.com/${'a'.repeat(2029)}`],
  ])('drops a photo that is %s', (_, image) => {
    expect(newPerson.parse({ name: 'Grace', image })).toEqual({ name: 'Grace', image: null })
  })

  it.each([
    ['blank', '   '],
    ['over 100 characters', 'a'.repeat(101)],
  ])('rejects a name that is %s', (_, name) => {
    expect(newPerson.safeParse({ name, image: null }).success).toBe(false)
  })
})
