/** Base64 of `bytes`, or of `text` as UTF-8. Workers have no Buffer, so this goes through btoa. */
export function base64(content: string | Uint8Array) {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}
