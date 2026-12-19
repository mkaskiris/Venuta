import { create } from 'qrcode'

/**
 * The QR code a door scanner reads for a seat: it carries only the seat's `checkInToken`.
 * `path` draws its dark modules, one unit square each, on a `size`-unit square grid.
 */
export function ticketCode(checkInToken: string) {
  const { modules } = create(checkInToken, { errorCorrectionLevel: 'M' })
  let path = ''
  for (let y = 0; y < modules.size; y++) {
    for (let x = 0; x < modules.size; x++) {
      if (modules.get(y, x)) path += `M${x} ${y}h1v1h-1z`
    }
  }
  return { size: modules.size, path }
}
