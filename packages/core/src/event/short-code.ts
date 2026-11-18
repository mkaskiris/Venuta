// An Event's link is `<title-slug>-<code>`; only the code identifies it (docs/adr/0004).

/** Lowercase letters and digits, without the lookalikes i, l, o, 0 and 1. */
const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789'
const length = 8
const codePattern = new RegExp(`^[${alphabet}]{${length}}$`)
const maxTitleLength = 60

/** A random short code. Not checked for uniqueness: the insert retries on a collision. */
export function newShortCode() {
  let code = ''
  while (code.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length * 2))) {
      // Bytes past the last whole multiple of the alphabet would favour its first letters.
      if (byte < 256 - (256 % alphabet.length) && code.length < length) {
        code += alphabet[byte % alphabet.length]
      }
    }
  }
  return code
}

/** The Event's URL segment: its title in lowercase letters and digits, then its code. */
export function eventSlug(title: string, code: string) {
  const titlePart = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, maxTitleLength)
    .replace(/-$/, '')
  return titlePart ? `${titlePart}-${code}` : code
}

/** The short code at the end of an Event's URL segment, or undefined when it has none. */
export function shortCodeOf(slug: string) {
  const code = slug.slice(slug.lastIndexOf('-') + 1)
  return codePattern.test(code) ? code : undefined
}
