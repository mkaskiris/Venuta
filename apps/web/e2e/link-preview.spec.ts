import type { Page } from '@playwright/test'
import {
  addPerformer,
  cancelEvent,
  createEvent,
  createOrg,
  eventWithFreeTicketTypes,
  publishEvent,
  publishedEvent,
  signedInPerson,
} from './arrange'
import { expect, test } from './fixtures'
import { blue, colorsAt, expectColors, green, quadrants, red, yellow } from './image-picker'
import { screenshots } from './shots'

const tag = (page: Page, name: string) =>
  page.locator(`head meta[property="${name}"]`).getAttribute('content')

/** Opens the picture that the page at `path` names in its tags, as the only thing on the page. */
async function openPicture(page: Page, path: string) {
  await page.goto(path)
  const url = (await tag(page, 'og:image')) ?? ''
  const response = await page.goto(url)
  expect(response?.status()).toBe(200)
  expect(response?.headers()).toMatchObject({
    'content-type': 'image/png',
    'cache-control': 'public, max-age=31536000, immutable',
  })
  const bytes = (await response?.body()) ?? Buffer.alloc(0)
  // Read from the PNG's own header.
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1200, 630])
  return { url, bytes }
}

test.use({ viewport: { width: 1200, height: 630 } })

test('a shared Event has a picture of its ticket, and one on its line-up the same', async ({
  page,
}) => {
  const owner = await signedInPerson(page.request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Northwind Events' })
  const slug = await createEvent(owner, org, { title: 'Athens Product Night' })
  const { id } = await addPerformer(owner, org, slug, { name: 'Ada Lovelace' })
  await publishEvent(owner, org, slug)
  const shot = screenshots(page)

  const { url } = await openPicture(page, `/events/${slug}`)
  await shot('picture')

  await page.goto(`/events/${slug}/line-up/${id}`)
  expect(await tag(page, 'og:image')).toBe(url)
})

test('the picture shows the banner on the ticket', async ({ page }) => {
  // The picker saves a banner as WebP.
  const banner = await quadrants(page, [red, green, blue, yellow], [1280, 1280], 'image/webp')
  const slug = await eventWithFreeTicketTypes(page.request, { banner })

  const { bytes } = await openPicture(page, `/events/${slug}`)

  await screenshots(page)('banner')
  // The middle of each quarter of the banner.
  const { colors } = await colorsAt(page, bytes, [
    [0.745, 0.27],
    [0.858, 0.27],
    [0.745, 0.49],
    [0.858, 0.49],
  ])
  expectColors(colors, [red, green, blue, yellow])
})

test('a long Greek title is cut, and accented letters are drawn', async ({ page }) => {
  const slug = await publishedEvent(
    page.request,
    {
      look: 'gold',
      title:
        'Βραδιά Προϊόντος στην Αθήνα: Zürich Crème Brûlée, Łódź, Ñandú και άλλες ιστορίες για μηχανικούς',
      location: {
        kind: 'in_person',
        venueName: 'Τεχνόπολις Δήμου Αθηναίων',
        address: 'Πειραιώς 100',
      },
      endsAt: '2099-05-22T17:00',
    },
    { name: 'Βόρειος Άνεμος Εκδηλώσεις' },
  )

  await openPicture(page, `/events/${slug}`)

  await screenshots(page)('greek-and-accents')
})

test('a Cancelled Event’s picture says so, and its earlier address leads to it', async ({
  page,
}) => {
  const owner = await signedInPerson(page.request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, {
    title: 'Tech Summit',
    look: 'violet',
    location: { kind: 'online', url: 'https://meet.example/secret-room' },
  })
  await publishEvent(owner, org, slug)
  const before = await openPicture(page, `/events/${slug}`)
  await screenshots(page)('online')

  await cancelEvent(owner, org, slug)

  const after = await openPicture(page, `/events/${slug}`)
  await screenshots(page)('cancelled')
  expect(after.url).not.toBe(before.url)
  expect(after.bytes.equals(before.bytes)).toBe(false)
  const outdated = await page.request.get(before.url, { maxRedirects: 0 })
  expect(outdated.status()).toBe(302)
  expect(new URL(outdated.headers().location ?? '', before.url).href).toBe(after.url)
})

test('a Draft has no picture, even for its owner', async ({ page }) => {
  const owner = await signedInPerson(page.request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })

  expect((await page.request.get(`/events/${slug}/picture.png`)).status()).toBe(404)
})
