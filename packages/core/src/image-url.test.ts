import { describe, expect, it } from 'vitest'
import { imageUrl } from './image-url.ts'

describe('imageUrl', () => {
  it.each([
    ['an https URL', 'https://example.com/logo.png'],
    ['an http URL', 'http://localhost:9000/bucket/logo.png'],
    ['a URL of exactly 2048 characters', `https://example.com/${'a'.repeat(2028)}`],
  ])('accepts %s', (_, url) => {
    expect(imageUrl.parse(url)).toBe(url)
  })

  it.each([
    ['not a URL', 'logo.png'],
    ['a javascript: URL', 'javascript:alert(1)'],
    ['a data: URL', 'data:image/png;base64,AAAA'],
    ['an ftp URL', 'ftp://example.com/logo.png'],
    ['over 2048 characters', `https://example.com/${'a'.repeat(2029)}`],
  ])('rejects %s', (_, url) => {
    expect(imageUrl.safeParse(url).success).toBe(false)
  })
})
