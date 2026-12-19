import type { EmailMessage } from '@venuta/core'

/**
 * A message's files, then its inline PNGs, base64-encoded for an HTTP mail API;
 * one with a `contentId` is inline. `undefined` when there are none.
 */
export function encodedAttachments({ attachments = [], inlineImages = [] }: EmailMessage) {
  if (!attachments.length && !inlineImages.length) return undefined
  return [
    ...attachments.map((attachment) => ({
      filename: attachment.filename,
      contentType: attachment.contentType,
      contentId: undefined,
      content: base64(attachment.content),
    })),
    ...inlineImages.map((image) => ({
      filename: `${image.contentId}.png`,
      contentType: 'image/png',
      contentId: image.contentId,
      content: base64(image.content),
    })),
  ]
}

/** Base64 of `bytes`, or of `text` as UTF-8. Workers have no Buffer, so this goes through btoa. */
function base64(content: string | Uint8Array) {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}
