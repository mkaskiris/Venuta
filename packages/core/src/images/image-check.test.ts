import { describe, expect, it } from 'vitest'
import { gif, images, pngClaiming } from '../testing/image-fixtures.ts'
import { checkImage } from './image-check.ts'

const text = (content: string) => new TextEncoder().encode(content)

/** `file` with trailing bytes up to `size`, which decoders ignore. */
function paddedTo(size: number, file: Uint8Array) {
  const padded = new Uint8Array(size)
  padded.set(file)
  return padded
}

/** `images.webpExtended` whose header claims `width` × `height`. */
function webpClaiming(width: number, height: number) {
  const webp = images.webpExtended.slice()
  const header = new DataView(webp.buffer)
  // Two 24-bit fields, each one less than the size.
  header.setUint32(24, (width - 1) | (((height - 1) & 0xff) << 24), true)
  header.setUint16(28, (height - 1) >> 8, true)
  return webp
}

/** `images.jpegWithExif` whose frame header claims `width` × `height`. */
function jpegClaiming(width: number, height: number) {
  const jpeg = images.jpegWithExif.slice()
  const header = new DataView(jpeg.buffer)
  const frame = jpeg.findIndex((byte, at) => byte === 0xff && jpeg[at + 1] === 0xc2)
  header.setUint16(frame + 5, height)
  header.setUint16(frame + 7, width)
  return jpeg
}

const file = (bytes: Uint8Array<ArrayBuffer>, name: string, type: string) =>
  new File([bytes], name, { type })

describe('checkImage', () => {
  it.each([
    ['a PNG', images.png, 'image/png'],
    ['a JPEG', images.jpeg, 'image/jpeg'],
    ['a progressive JPEG with EXIF data', images.jpegWithExif, 'image/jpeg'],
    ['a lossy WebP', images.webpLossy, 'image/webp'],
    ['a lossless WebP', images.webpLossless, 'image/webp'],
    ['a transparent WebP with EXIF data', images.webpExtended, 'image/webp'],
    ['a PNG of exactly 5 MB', paddedTo(5 * 1024 * 1024, images.png), 'image/png'],
    ['a PNG of exactly 50 megapixels', pngClaiming(10_000, 5_000), 'image/png'],
    ['a WebP of exactly 50 megapixels', webpClaiming(10_000, 5_000), 'image/webp'],
    ['a JPEG of exactly 50 megapixels', jpegClaiming(10_000, 5_000), 'image/jpeg'],
  ])('accepts %s whatever its name and declared type say', async (_, bytes, contentType) => {
    const checked = await checkImage(file(bytes, 'notes.txt', 'text/plain'))

    if (!checked.ok) throw new Error(checked.reason)
    expect(checked.value.contentType).toBe(contentType)
    // `toEqual` takes seconds on 5 MB.
    expect(Buffer.compare(checked.value.bytes, bytes)).toBe(0)
  })

  it.each([
    ['a PNG over 5 MB', paddedTo(5 * 1024 * 1024 + 1, images.png), 'IMAGE_TOO_LARGE'],
    ['a PNG over 50 megapixels', pngClaiming(10_000, 5_001), 'IMAGE_TOO_MANY_PIXELS'],
    ['a WebP over 50 megapixels', webpClaiming(10_000, 5_001), 'IMAGE_TOO_MANY_PIXELS'],
    ['a JPEG over 50 megapixels', jpegClaiming(10_000, 5_001), 'IMAGE_TOO_MANY_PIXELS'],
    ['a GIF', gif, 'IMAGE_UNSUPPORTED'],
    ['an SVG', text('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'IMAGE_UNSUPPORTED'],
    ['a web page', text('<!doctype html><script>alert(1)</script>'), 'IMAGE_UNSUPPORTED'],
    ['an empty file', new Uint8Array(), 'IMAGE_UNSUPPORTED'],
    ['a PNG signature alone', images.png.slice(0, 8), 'IMAGE_UNSUPPORTED'],
    ['a PNG with no width', pngClaiming(0, 32), 'IMAGE_UNSUPPORTED'],
    ['a JPEG cut before its size', images.jpegWithExif.slice(0, 200), 'IMAGE_UNSUPPORTED'],
    [
      'another RIFF file, such as a WAV',
      text(`RIFF\0\0\0\0WAVEfmt ${'\0'.repeat(30)}`),
      'IMAGE_UNSUPPORTED',
    ],
  ])('refuses %s named and declared as a PNG', async (_, bytes, reason) => {
    expect(await checkImage(file(bytes, 'photo.png', 'image/png'))).toEqual({ ok: false, reason })
  })
})
