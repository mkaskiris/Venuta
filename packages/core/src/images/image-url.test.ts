import { describe, expect, it } from 'vitest'
import { imageUrls } from './image-url.ts'

const key = 'profiles/ada/photo/1'

describe('imageUrls', () => {
  it.each([
    ['a bucket path', 'http://localhost:9000/venuta', 'http://localhost:9000/venuta/'],
    ['a trailing slash', 'http://localhost:9000/venuta/', 'http://localhost:9000/venuta/'],
    ['a domain alone', 'https://images.venuta.test', 'https://images.venuta.test/'],
  ])('serves the original without transformations, on %s', (_, baseUrl, expected) => {
    expect(imageUrls({ baseUrl, transformations: false })(key, 256)).toBe(`${expected}${key}`)
  })

  it.each([
    [
      'https://images.venuta.test',
      'https://images.venuta.test/cdn-cgi/image/width=256,format=auto/profiles/ada/photo/1',
    ],
    [
      'https://venuta.test/images/',
      'https://venuta.test/cdn-cgi/image/width=256,format=auto/images/profiles/ada/photo/1',
    ],
  ])('asks Cloudflare for the width and format with transformations, on %s', (baseUrl, expected) => {
    expect(imageUrls({ baseUrl, transformations: true })(key, 256)).toBe(expected)
  })
})
