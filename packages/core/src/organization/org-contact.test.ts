import { describe, expect, it } from 'vitest'
import { orgSupportEmail, orgTermsUrl } from './org-contact.ts'

describe('orgSupportEmail', () => {
  it.each([
    ['help@acme.example', 'help@acme.example'],
    ['  help@acme.example  ', 'help@acme.example'],
  ])('accepts %j as %j', (email, expected) => {
    expect(orgSupportEmail.parse(email)).toBe(expected)
  })

  it.each([
    ['an empty string', ''],
    ['only whitespace', '   '],
    ['no @', 'help.acme.example'],
    ['no domain', 'help@'],
    ['more than 254 characters', `${'a'.repeat(64)}@${'b'.repeat(186)}.com`],
  ])('rejects an address with %s', (_, email) => {
    expect(orgSupportEmail.safeParse(email).success).toBe(false)
  })
})

describe('orgTermsUrl', () => {
  it.each([
    ['https://acme.example/terms', 'https://acme.example/terms'],
    ['  https://acme.example/terms  ', 'https://acme.example/terms'],
    ['https://acme.example/my terms (v2).pdf', 'https://acme.example/my%20terms%20%28v2%29.pdf'],
  ])('accepts %j as %j', (url, expected) => {
    expect(orgTermsUrl.parse(url)).toBe(expected)
  })

  it.each([
    ['an http URL', 'http://acme.example/terms'],
    ['a javascript: URL', 'javascript:alert(1)'],
    ['not a URL', 'acme.example/terms'],
    ['more than 1000 characters', `https://acme.example/${'a'.repeat(980)}`],
    ['more than 1000 characters once encoded', `https://acme.example/${' a'.repeat(300)}`],
  ])('rejects %s', (_, url) => {
    expect(orgTermsUrl.safeParse(url).success).toBe(false)
  })
})
