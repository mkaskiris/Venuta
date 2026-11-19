import { describe, expect, it } from 'vitest'
import { sameSitePath, toSignIn } from './redirect'

describe('sameSitePath', () => {
  it.each(['/', '/events/summit-ab23cd45', '/orgs/acme?tab=events'])('accepts %s', (path) => {
    expect(sameSitePath(path)).toBe(path)
  })

  it.each([
    ['another origin', 'https://evil.example/'],
    ['a protocol-relative URL', '//evil.example'],
    ['a backslash browsers read as a slash', '/\\evil.example'],
    ['a tab URL parsers strip', '/\t/evil.example'],
    ['a newline URL parsers strip', '/\n/evil.example'],
    ['a host that does not parse', '//['],
    ['a host naming the base the check resolves against', '//a.invalid/foo'],
    ['a relative path', 'events/summit'],
    ['a script URL', 'javascript:alert(1)'],
    ['an empty string', ''],
    ['a number', 42],
    ['nothing', undefined],
  ])('refuses %s', (_, value) => {
    expect(sameSitePath(value)).toBeUndefined()
  })
})

describe('toSignIn', () => {
  it('sends the visitor to sign in with the page to come back to', () => {
    expect(toSignIn({ href: '/orgs/acme/events?page=2' }).options).toMatchObject({
      to: '/sign-in',
      search: { redirect: '/orgs/acme/events?page=2' },
    })
  })
})
