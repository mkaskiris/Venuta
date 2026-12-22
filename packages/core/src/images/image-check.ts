export const imageLimits = {
  bytes: 5 * 1024 * 1024,
  pixels: 50_000_000,
}

const sizeReaders = {
  'image/jpeg': jpegSize,
  'image/png': pngSize,
  'image/webp': webpSize,
}

export type ImageType = keyof typeof sizeReaders

export const imageTypes = Object.keys(sizeReaders) as ImageType[]

export type ImageRefusal = 'IMAGE_TOO_LARGE' | 'IMAGE_UNSUPPORTED' | 'IMAGE_TOO_MANY_PIXELS'

// A `Result` spelled out: the browser runs this check too, and `Result` lives in packages/db.
type CheckedImage =
  | { ok: true; value: { contentType: ImageType; bytes: Uint8Array<ArrayBuffer> } }
  | { ok: false; reason: ImageRefusal }

/** Accepts a JPEG, PNG or WebP within `imageLimits`, going by its bytes and never its name or declared type. */
export async function checkImage(file: Blob): Promise<CheckedImage> {
  if (file.size > imageLimits.bytes) return { ok: false, reason: 'IMAGE_TOO_LARGE' }
  const bytes = new Uint8Array(await file.arrayBuffer())
  const header = readHeader(new DataView(bytes.buffer))
  if (!header) return { ok: false, reason: 'IMAGE_UNSUPPORTED' }
  if (header.width * header.height > imageLimits.pixels) {
    return { ok: false, reason: 'IMAGE_TOO_MANY_PIXELS' }
  }
  return { ok: true, value: { contentType: header.contentType, bytes } }
}

type Size = { width: number; height: number }

function readHeader(file: DataView) {
  // Shorter than any real image, and long enough for every fixed offset read below.
  if (file.byteLength < 30) return undefined
  for (const contentType of imageTypes) {
    const size = sizeReaders[contentType](file)
    if (size?.width && size.height) return { contentType, ...size }
  }
  return undefined
}

function textAt(file: DataView, offset: number, length: number) {
  return String.fromCharCode(...new Uint8Array(file.buffer, offset, length))
}

function pngSize(file: DataView): Size | undefined {
  if (textAt(file, 0, 8) !== '\x89PNG\r\n\x1a\n' || textAt(file, 12, 4) !== 'IHDR') return undefined
  return { width: file.getUint32(16), height: file.getUint32(20) }
}

/** The size is in the frame header (SOF), after any number of metadata segments. */
function jpegSize(file: DataView): Size | undefined {
  if (file.getUint16(0) !== 0xffd8) return undefined
  let offset = 2
  while (offset + 9 <= file.byteLength) {
    if (file.getUint8(offset) !== 0xff) return undefined
    const marker = file.getUint8(offset + 1)
    if (marker === 0xff) {
      // Segments may be padded with extra 0xff bytes.
      offset += 1
      continue
    }
    // SOF0 to SOF15, less the three codes in that range that mark other segments.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: file.getUint16(offset + 5), width: file.getUint16(offset + 7) }
    }
    // Image data or the end of the file, with no frame header before it.
    if (marker === 0xda || marker === 0xd9) return undefined
    offset += 2 + file.getUint16(offset + 2)
  }
  return undefined
}

function webpSize(file: DataView): Size | undefined {
  if (textAt(file, 0, 4) !== 'RIFF' || textAt(file, 8, 4) !== 'WEBP') return undefined
  const uint24 = (offset: number) =>
    file.getUint16(offset, true) | (file.getUint8(offset + 2) << 16)
  switch (textAt(file, 12, 4)) {
    case 'VP8 ':
      if (uint24(23) !== 0x2a019d) return undefined
      return {
        width: file.getUint16(26, true) & 0x3fff,
        height: file.getUint16(28, true) & 0x3fff,
      }
    case 'VP8L': {
      if (file.getUint8(20) !== 0x2f) return undefined
      const bits = file.getUint32(21, true)
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
    }
    case 'VP8X':
      return { width: uint24(24) + 1, height: uint24(27) + 1 }
    default:
      return undefined
  }
}
