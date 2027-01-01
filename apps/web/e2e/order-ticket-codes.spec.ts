import { shortCodeOf } from '@venuta/core'
import {
  type ApiPerson,
  addSession,
  cancelEvent,
  createEvent,
  createOrg,
  newEmail,
  publishEvent,
  register,
  showAgenda,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { emailTo, mailpitUrl, openEmailTo, partOf } from './mailpit'
import { showPdf } from './pdf'
import { scan } from './scan'
import { gotoHydrated } from './session'
import { screenshots } from './shots'
import { qrCode } from './stack'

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
      'Your 2 tickets for Tech Summit',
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

test('the Buyer can scan the code of their own ticket in the confirmation, and of each unnamed one in its PDF', async ({
  page,
  request,
}) => {
  const buyer = await signedInPerson(request, 'Ada King')
  const org = await createOrg(buyer, { name: 'Acme' })
  const slug = await createEvent(buyer, org, { title: 'Tech Summit' })
  await publishEvent(buyer, org, slug)
  await register(buyer, slug, 3)
  const tokens = await tokensOnMyTickets(buyer, slug)
  const email = await emailTo(buyer.email, 'Your 3 tickets for Tech Summit')
  expect(email.Inline.map((part) => part.ContentType)).toEqual(['image/png'])
  expect(email.Attachments.map((part) => part.FileName)).toEqual([
    `${slug}.ics`,
    'Ticket 2 - General admission.pdf',
    'Ticket 3 - General admission.pdf',
  ])
  await page.goto(`${mailpitUrl}/view/${email.ID}.html`)
  const own = page.getByAltText('QR code for ticket 1: General admission, Your ticket')
  expect(await scan(own)).toBe(tokens[0])
  expect(new Set(tokens).size).toBe(3)
  const shot = screenshots(page, { fullPage: true })
  await shot('group-confirmation')
  for (const [index, part] of email.Attachments.slice(1).entries()) {
    expect(part.ContentType).toBe('application/pdf')
    const pdf = await showPdf(page, await partOf(email, part))
    expect(await scan(pdf)).toBe(tokens[index + 1])
  }
})

test('a Buyer of two Orders finds the ticket of each PDF on My tickets by its Order and number', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  const buyer = await signInPage(page, 'Ada King')
  await register(buyer, slug, 3)
  const first = await emailTo(buyer.email, 'Your 3 tickets for Tech Summit')
  await register(buyer, slug, 2, [], true)
  const second = await emailTo(buyer.email, 'Your 2 tickets for Tech Summit')
  const shot = screenshots(page)
  const pdfs = []
  for (const email of [first, second]) {
    for (const part of email.Attachments.filter((each) => each.ContentType === 'application/pdf')) {
      const pdf = await showPdf(page, await partOf(email, part))
      pdfs.push({ name: part.FileName, code: await scan(pdf) })
    }
  }
  await shot('second-order-pdf')
  expect(pdfs.map(({ name }) => name)).toEqual([
    'Ticket 2 - General admission.pdf',
    'Ticket 3 - General admission.pdf',
    'Order 2 - Ticket 1 - General admission.pdf',
    'Order 2 - Ticket 2 - General admission.pdf',
  ])

  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  const rows = page.getByRole('region', { name: 'Tickets' }).getByRole('listitem')
  await expect(rows.getByText(/^(Order|Ticket) \d$/)).toHaveText([
    ...['Order 1', 'Ticket 1', 'Ticket 2', 'Ticket 3'],
    ...['Order 2', 'Ticket 1', 'Ticket 2'],
  ])
  for (const [row, pdf, label] of [
    [1, 0, 'QR code for Order 1, ticket 2: General admission, Unnamed'],
    [2, 1, 'QR code for Order 1, ticket 3: General admission, Unnamed'],
    [3, 2, 'QR code for Order 2, ticket 1: General admission, Unnamed'],
    [4, 3, 'QR code for Order 2, ticket 2: General admission, Unnamed'],
  ] as const) {
    await rows
      .nth(row)
      .getByRole('button', { name: /Show QR code/ })
      .click()
    await expect(qrCode(page)).toHaveAccessibleName(label)
    expect(await scan(qrCode(page))).toBe(pdfs[pdf]?.code)
  }
  await rows.nth(4).scrollIntoViewIfNeeded()
  await shot('numbers-on-my-tickets')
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

test('the PDF of a day ticket shows its own day, and its Sessions on a second page', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Northwind Events' })
  const slug = await createEvent(owner, org, {
    title: 'Athens Founders Summit',
    startsAt: '2099-05-08T18:00',
    endsAt: '2099-05-10T19:00',
    admits: { kind: 'days', days: ['2099-05-09'] },
  })
  await publishEvent(owner, org, slug)
  const talk = { day: 2, startsAt: '10:00', endsAt: '11:30', room: 'Room 2' }
  await addSession(owner, org, slug, { ...talk, title: 'Pricing workshop', places: 20 })
  await addSession(owner, org, slug, {
    ...{ ...talk, startsAt: '12:00', endsAt: '13:00', room: 'Main hall' },
    title: 'Hiring your first ten people',
  })
  await showAgenda(owner, org, slug)
  const buyer = await signedInPerson(request, 'Eleni Markou')
  await register(buyer, slug, 2)
  const email = await emailTo(buyer.email)
  const [file] = email.Attachments.filter((part) => part.ContentType === 'application/pdf')
  if (!file) throw new Error('No PDF')
  const bytes = await partOf(email, file)
  const shot = screenshots(page)

  const ticket = await showPdf(page, bytes)
  expect(await scan(ticket)).toBe((await tokensOnMyTickets(buyer, slug))[1])
  await shot('day-ticket-pdf')
  await showPdf(page, bytes, 2)
  await shot('day-ticket-pdf-sessions')
})

test('ticket emails say which days and Sessions each ticket is for', async ({ page, request }) => {
  const weekend = {
    title: 'Athens Founders Summit',
    startsAt: '2099-05-08T18:00',
    endsAt: '2099-05-10T19:00',
    admits: { kind: 'days' as const, days: ['2099-05-09', '2099-05-10'] },
  }
  const morning = { day: 2, startsAt: '10:00', endsAt: '11:30' }
  const order = async (namedTickets: boolean, attendees?: { name: string; email: string }[]) => {
    const owner = await signedInPerson(request, 'Olive Owner')
    const org = await createOrg(owner, { name: 'Northwind Events' })
    const slug = await createEvent(owner, org, { ...weekend, namedTickets })
    await publishEvent(owner, org, slug)
    const add = (session: Parameters<typeof addSession>[3]) => addSession(owner, org, slug, session)
    const pricing = await add({ ...morning, title: 'Pricing workshop', room: 'Room 2', places: 20 })
    const sales = await add({ ...morning, title: 'Your first sales hire', room: 'Main hall' })
    const hiring = await add({ ...morning, day: 3, title: 'Hiring your first ten people' })
    await showAgenda(owner, org, slug)
    const buyer = await signedInPerson(request, 'Eleni Markou')
    const sessions = [
      [pricing, hiring],
      [sales, hiring],
      [pricing, hiring],
    ]
    await register(buyer, slug, attendees ?? 3, [], false, null, sessions)
    return { buyer, myTickets: new RegExp(`/my-tickets\\?event=${slug}$`) }
  }
  const shot = screenshots(page, { fullPage: true })

  const { buyer, myTickets } = await order(false)
  await openEmailTo(page, buyer.email)
  await expect(page.getByRole('link', { name: 'My tickets' })).toHaveAttribute('href', myTickets)
  await expect(page.getByText('1 General admission ticket')).toHaveCount(2)
  await shot('confirmation')
  const guest = { name: 'Nikos Pappas', email: newEmail() }
  const invited = await order(true, [guest])
  await openEmailTo(page, guest.email)
  await expect(page.getByText('Some Sessions need a place.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Sign in with this email address' })).toHaveAttribute(
    'href',
    invited.myTickets,
  )
  await shot('guest')
})

test('a ticket for two Sessions has their dates in its email, its PDF and My tickets, also once cancelled', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Northwind Events' })
  const slug = await createEvent(owner, org, {
    title: 'Athens Founders Summit',
    startsAt: '2099-05-08T18:00',
    endsAt: '2099-05-11T19:00',
    admits: { kind: 'sessions', count: 2 },
  })
  const morning = { startsAt: '10:00', endsAt: '11:30' }
  await addSession(owner, org, slug, { ...morning, day: 2, title: 'Pricing workshop' })
  await addSession(owner, org, slug, { ...morning, day: 3, title: 'Hiring your first ten people' })
  await showAgenda(owner, org, slug)
  await publishEvent(owner, org, slug)
  const buyer = await signInPage(page, 'Eleni Markou')
  await register(buyer, slug, 2)
  const shot = screenshots(page)

  await openEmailTo(page, buyer.email)
  await expect(page.getByText('9–10 May', { exact: true })).toBeVisible()
  await shot('email')
  const email = await emailTo(buyer.email)
  const [file] = email.Attachments.filter((part) => part.ContentType === 'application/pdf')
  if (!file) throw new Error('No PDF')
  await showPdf(page, await partOf(email, file))
  await shot('pdf')

  await gotoHydrated(page, '/my-tickets')
  const main = page.getByRole('main')
  await expect(main.locator('[data-slot=ticket]')).toContainText('9–10 May · 2099')
  await expect(main.getByText('Sat 9 May and Sun 10 May', { exact: true })).toBeVisible()
  await expect(main.getByRole('button', { name: 'Show QR codes' })).toBeEnabled()
  await shot('my-tickets')
  await cancelEvent(owner, org, slug)
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await expect(main.locator('[data-slot=ticket]')).toContainText('9–10May')
  await shot('cancelled')
})
