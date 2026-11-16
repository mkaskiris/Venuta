import { describe, expect, it } from 'vitest'
import { orgName } from './org-name.ts'

describe('orgName', () => {
  it.each([
    ['Acme Events', 'Acme Events'],
    ['  Acme Events  ', 'Acme Events'],
    ['A', 'A'],
    ['a'.repeat(100), 'a'.repeat(100)],
    [` ${'a'.repeat(100)} `, 'a'.repeat(100)],
  ])('accepts %j as %j', (name, expected) => {
    expect(orgName.parse(name)).toBe(expected)
  })

  it.each([
    ['an empty string', ''],
    ['only whitespace', '   '],
    ['more than 100 characters', 'a'.repeat(101)],
  ])('rejects a name with %s', (_, name) => {
    expect(orgName.safeParse(name).success).toBe(false)
  })
})
