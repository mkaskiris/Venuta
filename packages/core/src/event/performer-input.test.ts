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
    name: 'a'.repeat(60),
    headline: 'a'.repeat(60),
    company: 'a'.repeat(60),
    bio: 'a'.repeat(3000),
  }
  expect(performerInput.parse(longest)).toEqual(longest)
})

it.each([
  ['an unknown role', { kind: 'moderator' }, 'kind'],
  ['no role', { kind: undefined }, 'kind'],
  ['a blank name', { name: '  ' }, 'name'],
  ['a name over 60 characters', { name: 'a'.repeat(61) }, 'name'],
  ['a headline over 60 characters', { headline: 'a'.repeat(61) }, 'headline'],
  ['a company over 60 characters', { company: 'a'.repeat(61) }, 'company'],
  ['a bio over 3000 characters', { bio: 'a'.repeat(3001) }, 'bio'],
])('rejects %s', (_, change, path) => {
  const result = performerInput.safeParse({ kind: 'host', name: 'Ada', ...change })
  expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual([path])
})
