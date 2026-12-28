import { expect, it } from 'vitest'
import { performerInput } from './performer-input.ts'

it('takes a Performer with only a name', () => {
  expect(performerInput.parse({ kind: 'speaker', name: ' Ada ' })).toEqual({
    kind: 'speaker',
    name: 'Ada',
    headline: '',
    company: '',
    bio: '',
  })
})

it('takes each field at its limit', () => {
  const longest = {
    kind: 'artist',
    name: 'a'.repeat(120),
    headline: 'a'.repeat(160),
    company: 'a'.repeat(120),
    bio: 'a'.repeat(3000),
  }
  expect(performerInput.parse(longest)).toEqual(longest)
})

it.each([
  ['an unknown role', { kind: 'moderator' }, 'kind'],
  ['no role', { kind: undefined }, 'kind'],
  ['a blank name', { name: '  ' }, 'name'],
  ['a name over 120 characters', { name: 'a'.repeat(121) }, 'name'],
  ['a headline over 160 characters', { headline: 'a'.repeat(161) }, 'headline'],
  ['a company over 120 characters', { company: 'a'.repeat(121) }, 'company'],
  ['a bio over 3000 characters', { bio: 'a'.repeat(3001) }, 'bio'],
])('rejects %s', (_, change, path) => {
  const result = performerInput.safeParse({ kind: 'host', name: 'Ada', ...change })
  expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual([path])
})
