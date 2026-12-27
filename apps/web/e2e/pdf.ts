import { fileURLToPath } from 'node:url'
import type { Page } from '@playwright/test'

// Set by the two scripts below, which `showPdf` runs in the page.
declare const pdfjsLib: typeof import('pdfjs-dist')

const script = (name: string) => ({
  path: fileURLToPath(import.meta.resolve(`pdfjs-dist/build/${name}.min.mjs`)),
  type: 'module',
})

/** Shows the first page of the PDF `bytes` in `page` as one image, which it returns. */
export async function showPdf(page: Page, bytes: Uint8Array) {
  await page.goto('about:blank')
  await page.addScriptTag(script('pdf.worker'))
  await page.addScriptTag(script('pdf'))
  await page.evaluate(async (data) => {
    const pdf = await pdfjsLib.getDocument({ data: Uint8Array.from(data) }).promise
    const first = await pdf.getPage(1)
    const viewport = first.getViewport({ scale: 1.6 })
    const canvas = document.createElement('canvas')
    canvas.width = viewport.width
    canvas.height = viewport.height
    await first.render({ canvas, viewport }).promise
    const image = new Image()
    image.alt = 'PDF'
    image.src = canvas.toDataURL()
    await image.decode()
    document.body.replaceChildren(image)
  }, Array.from(bytes))
  return page.getByAltText('PDF')
}
