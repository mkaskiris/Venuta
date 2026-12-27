import { shortCodeOf } from '@venuta/core'
import { createEvent, createOrg, newEmail, publishEvent, register, signedInPerson } from './arrange'
import { expect, test } from './fixtures'
import { emailTo, mailpitUrl } from './mailpit'
import { scan } from './scan'
import { screenshots } from './shots'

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
  const viewer = await buyer.rpc<{ tickets: { id: string; own: boolean }[] }>('event/getTickets', {
    code,
  })
  const codes = await buyer.rpc<{ id: string; checkInToken: string }[]>('event/ticketCodes', {
    code,
  })
  expect(codes).toHaveLength(2)
  const shot = screenshots(page)
  for (const [address, subject, label] of [
    [
      buyer.email,
      "You're going to Tech Summit",
      'QR code for ticket 1: General admission, Your ticket',
    ],
    [
      guest,
      'got you a ticket for Tech Summit',
      'QR code for ticket 2: General admission, Grace Hopper',
    ],
  ] as const) {
    const own = address === buyer.email
    const email = await emailTo(address, subject)
    expect(email.Text).toContain(`/my-tickets?event=${slug}`)
    expect(email.Attachments.map((part) => part.FileName)).toEqual(own ? [`${slug}.ics`] : [])
    expect(email.Inline.map((part) => part.ContentType)).toEqual(['image/png'])
    await page.goto(`${mailpitUrl}/view/${email.ID}.html`)
    const link = own ? 'View your tickets' : 'Sign in with this email address'
    await expect(page.getByRole('link', { name: link })).toHaveAttribute(
      'href',
      new RegExp(`/my-tickets[?]event=${slug}$`),
    )
    if (!own) await expect(page.getByText('Grace Hopper', { exact: true })).toBeVisible()
    const token = await scan(page.getByAltText(label, { exact: true }))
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
  const email = await emailTo(buyer.email, "You're going to Tech Summit")
  expect(email.Inline.map((part) => part.ContentType)).toEqual([
    'image/png',
    'image/png',
    'image/png',
  ])
  expect(email.Attachments.map((part) => part.FileName)).toEqual([`${slug}.ics`])
  await page.goto(`${mailpitUrl}/view/${email.ID}.html`)
  const remaining = new Set(codes.map((item) => item.checkInToken))
  for (const [index, holder] of ['Your ticket', 'Unnamed', 'Unnamed'].entries()) {
    const token = await scan(
      page.getByAltText(`QR code for ticket ${index + 1}: General admission, ${holder}`, {
        exact: true,
      }),
    )
    expect(token && remaining.delete(token)).toBe(true)
  }
  expect(remaining.size).toBe(0)
  const shot = screenshots(page, { fullPage: true })
  await shot('group-confirmation')
})
