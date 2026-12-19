import jsQR from 'jsqr'
import { describe, expect, it } from 'vitest'
import { ticketCode } from './ticket-code'

const quietZone = 4
const scale = 4

/** Paints the code's path black on white, with the quiet zone a scanner needs, and reads it. */
function decode({ size, path }: ReturnType<typeof ticketCode>) {
  const width = (size + 2 * quietZone) * scale
  const pixels = new Uint8ClampedArray(width * width * 4).fill(255)
  for (const [, x, y] of path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) {
    for (let dy = 0; dy < scale; dy++) {
      for (let dx = 0; dx < scale; dx++) {
        const row = (Number(y) + quietZone) * scale + dy
        const column = (Number(x) + quietZone) * scale + dx
        pixels.fill(0, (row * width + column) * 4, (row * width + column) * 4 + 3)
      }
    }
  }
  return jsQR(pixels, width, width)?.data
}

describe('ticketCode', () => {
  it('decodes to its check-in token and nothing else', () => {
    const checkInToken = '3f2b9c1e-8a47-4d6b-9e2f-5c0a7b1d4e88'

    expect(decode(ticketCode(checkInToken))).toBe(checkInToken)
  })
})
