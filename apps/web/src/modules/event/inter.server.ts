import mediumFile from '@expo-google-fonts/inter/500Medium/Inter_500Medium.ttf?inline'
import extraBoldFile from '@expo-google-fonts/inter/800ExtraBold/Inter_800ExtraBold.ttf?inline'
import { create } from 'fontkit'
import { bytesOf } from '#/lib/data-url'

function openFont(bytes: Uint8Array) {
  const font = create(bytes)
  if ('fonts' in font) throw new Error('Expected one font, not a collection')
  return font
}

export const mediumBytes = bytesOf(mediumFile)
export const extraBoldBytes = bytesOf(extraBoldFile)

// Opened once: given the bytes, pdfkit would open them again for every PDF, which is most of the work.
export const medium = openFont(mediumBytes)
export const extraBold = openFont(extraBoldBytes)

/** `text` without the characters the font lacks, such as emoji, which would print as empty boxes. */
export function drawable(text: string) {
  return Array.from(text.normalize('NFC').replace(/\p{Default_Ignorable_Code_Point}/gu, ''))
    .filter((char) => /\s/.test(char) || medium.hasGlyphForCodePoint(char.codePointAt(0) ?? 0))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
}

/** In capitals by Greek rules, which drop the accents. Other scripts have the same capitals by them. */
export function capitals(text: string) {
  return drawable(text.toLocaleUpperCase('el'))
}
