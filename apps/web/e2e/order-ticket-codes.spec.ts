import type { Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core'
import jsQR from 'jsqr'
import { createEvent, createOrg, newEmail, publishEvent, register, signedInPerson } from './arrange'
import { expect, test } from './fixtures'
import { emailTo, mailpitUrl } from './mailpit'
import { screenshots } from './shots'

async function scan(page: Page, label: string) {
  const image = page.getByAltText(label, { exact: true })
  await expect(image).toBeVisible()
  const { pixels, width, height } = await image.evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const { width, height } = canvas
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No canvas context')
    context.drawImage(img, 0, 0)
    return { pixels: Array.from(context.getImageData(0, 0, width, height).data), width, height }
  })
  return jsQR(new Uint8ClampedArray(pixels), width, height)?.data
}

test('the Buyer and their guest can each scan their own ticket in Mailpit without signing in', async ({
  page,
  request,
}) => {
  const buyer = await signedInPerson(request, 'Ada King')
  const org = await createOrg(buyer, { name: 'Acme' })
  const slug = await createEvent(buyer, org, { title: 'Tech Summit', namedTickets: true })
  await publishEvent(buyer, org, slug)
  const guest = newEmail()
  await register(buyer, slug, [
    { name: 'Ada King', email: buyer.email },
    { name: 'Grace Hopper', email: guest },
  ])
  const code = shortCodeOf(slug)
  const { viewer } = await buyer.rpc<{ viewer: { tickets: { id: string; own: boolean }[] } }>(
    'event/getPublished',
    { code },
  )
  const codes = await buyer.rpc<{ id: string; checkInToken: string }[]>('event/ticketCodes', {
    code,
  })
  expect(codes).toHaveLength(2)
  const shot = screenshots(page)
  for (const [address, subject, label] of [
    [
      buyer.email,
      "You're registered for Tech Summit",
      'QR code for ticket 1: General admission, Your ticket',
    ],
    [
      guest,
      'You have a ticket for Tech Summit',
      'QR code for ticket 2: General admission, Grace Hopper',
    ],
  ] as const) {
    const own = address === buyer.email
    const email = await emailTo(address, subject)
    expect(email.Text).toContain(`/events/${slug}`)
    expect(email.Attachments.map((part) => part.FileName)).toEqual(own ? [`${slug}.ics`] : [])
    expect(email.Inline.map((part) => part.ContentType)).toEqual(['image/png'])
    await page.goto(`${mailpitUrl}/view/${email.ID}.html`)
    await expect(page.getByRole('link', { name: 'View the Event' })).toHaveAttribute(
      'href',
      new RegExp(`/events/${slug}$`),
    )
    if (!own) await expect(page.getByText('General admission · Grace Hopper')).toBeVisible()
    const token = await scan(page, label)
    const seat = viewer.tickets.find((ticket) => ticket.own === own)
    expect(codes.some((item) => item.id === seat?.id && item.checkInToken === token)).toBe(true)
    if (own) await shot('buyer-confirmation')
    else await shot('guest-invitation')
  }
})

test('the Buyer can scan a separate code for every unnamed seat in one confirmation', async ({
  page,
  request,
}) => {
  const buyer = await signedInPerson(request, 'Ada King')
  const org = await createOrg(buyer, { name: 'Acme' })
  const slug = await createEvent(buyer, org, { title: 'Tech Summit' })
  await publishEvent(buyer, org, slug)
  await register(buyer, slug, 3)
  const codes = await buyer.rpc<{ id: string; checkInToken: string }[]>('event/ticketCodes', {
    code: shortCodeOf(slug),
  })
  const email = await emailTo(buyer.email, "You're registered for Tech Summit")
  expect(email.Inline.map((part) => part.ContentType)).toEqual([
    'image/png',
    'image/png',
    'image/png',
  ])
  expect(email.Attachments.map((part) => part.FileName)).toEqual([`${slug}.ics`])
  await page.goto(`${mailpitUrl}/view/${email.ID}.html`)
  const remaining = new Set(codes.map((item) => item.checkInToken))
  for (const [index, holder] of ['Your ticket', 'Unnamed', 'Unnamed'].entries()) {
    const token = await scan(page, `QR code for ticket ${index + 1}: General admission, ${holder}`)
    expect(token && remaining.delete(token)).toBe(true)
  }
  expect(remaining.size).toBe(0)
  const shot = screenshots(page, { fullPage: true })
  await shot('group-confirmation')
})
