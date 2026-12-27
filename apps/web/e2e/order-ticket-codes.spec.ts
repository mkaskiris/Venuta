import { shortCodeOf } from '@venuta/core'
import {
  type ApiPerson,
  createEvent,
  createOrg,
  newEmail,
  publishEvent,
  register,
  signedInPerson,
} from './arrange'
import { expect, test } from './fixtures'
import { emailTo, mailpitUrl, partOf } from './mailpit'
import { showPdf } from './pdf'
import { scan } from './scan'
import { screenshots } from './shots'

/** The check-in tokens of the Buyer's tickets, in the order My tickets lists them. */
async function tokensOnMyTickets(buyer: ApiPerson, slug: string) {
  const code = shortCodeOf(slug)
  const { tickets } = await buyer.rpc<{ tickets: { id: string }[] }>('event/getTickets', { code })
  const codes = await buyer.rpc<{ id: string; checkInToken: string }[]>('event/ticketCodes', {
    code,
  })
  return tickets.map(({ id }) => codes.find((item) => item.id === id)?.checkInToken)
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

test('the Buyer can scan a separate code for every unnamed seat in one confirmation, and in its PDF', async ({
  page,
  request,
}) => {
  const buyer = await signedInPerson(request, 'Ada King')
  const org = await createOrg(buyer, { name: 'Acme' })
  const slug = await createEvent(buyer, org, { title: 'Tech Summit' })
  await publishEvent(buyer, org, slug)
  await register(buyer, slug, 3)
  const tokens = await tokensOnMyTickets(buyer, slug)
  const email = await emailTo(buyer.email, "You're going to Tech Summit")
  expect(email.Inline.map((part) => part.ContentType)).toEqual([
    'image/png',
    'image/png',
    'image/png',
  ])
  expect(email.Attachments.map((part) => part.FileName)).toEqual([
    `${slug}.ics`,
    'Ticket 2 - General admission.pdf',
    'Ticket 3 - General admission.pdf',
  ])
  await page.goto(`${mailpitUrl}/view/${email.ID}.html`)
  for (const [index, holder] of ['Your ticket', 'Unnamed', 'Unnamed'].entries()) {
    const token = await scan(
      page.getByAltText(`QR code for ticket ${index + 1}: General admission, ${holder}`, {
        exact: true,
      }),
    )
    expect(token).toBe(tokens[index])
  }
  expect(new Set(tokens).size).toBe(3)
  const shot = screenshots(page, { fullPage: true })
  await shot('group-confirmation')
  for (const [index, part] of email.Attachments.slice(1).entries()) {
    expect(part.ContentType).toBe('application/pdf')
    const pdf = await showPdf(page, await partOf(email, part))
    expect(await scan(pdf)).toBe(tokens[index + 1])
  }
})

test('the PDF of an unnamed ticket shows it in its look, with Greek in full', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Βόρειος Άνεμος' })
  const slug = await createEvent(owner, org, {
    title: 'Βραδιά Προϊόντος στην Αθήνα',
    startsAt: '2099-05-08T19:00',
    endsAt: '2099-05-08T23:00',
    location: { kind: 'in_person', venueName: 'Τεχνόπολις', address: 'Πειραιώς 100, Αθήνα' },
    look: 'gold',
  })
  await publishEvent(owner, org, slug)
  const buyer = await signedInPerson(request, 'Ελένη Μάρκου')
  await register(buyer, slug, 10)
  const email = await emailTo(buyer.email)
  const files = email.Attachments.filter((part) => part.ContentType === 'application/pdf')
  expect(files).toHaveLength(9)
  const fourth = files.find((part) => part.FileName === 'Ticket 4 - General admission.pdf')
  if (!fourth) throw new Error('No PDF of ticket 4')
  const pdf = await showPdf(page, await partOf(email, fourth))
  expect(await scan(pdf)).toBe((await tokensOnMyTickets(buyer, slug))[3])
  await screenshots(page)('ticket-pdf')
})
