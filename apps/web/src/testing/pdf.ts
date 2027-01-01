import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

/**
 * What a PDF's first page shows, or its page `number`: its size, its links, and each run of text with its place from the top
 * left.
 */
export async function readPdf(bytes: string | Uint8Array | undefined, number = 1) {
  if (!(bytes instanceof Uint8Array)) throw new Error('Not a PDF')
  // A copy, as pdf.js takes the bytes it is given.
  const pdf = await getDocument({ data: bytes.slice() }).promise
  const page = await pdf.getPage(number)
  const { width, height } = page.getViewport({ scale: 1 })
  const { items } = await page.getTextContent()
  const lines = items.flatMap((item) => {
    if (!('str' in item) || !item.str.trim()) return []
    const [, , , size, x, y] = item.transform as number[]
    if (size === undefined || x === undefined || y === undefined) throw new Error('No transform')
    return [{ text: item.str, size, left: x, right: x + item.width, baseline: height - y }]
  })
  const links = (await page.getAnnotations()).map(({ url }) => url)
  return { pages: pdf.numPages, width, height, lines, links }
}
