/** The bytes of a base64 data URL, such as an asset imported with `?inline`. */
export function bytesOf(dataUrl: string) {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
}
