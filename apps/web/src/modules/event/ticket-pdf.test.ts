import { describe, expect, it } from 'vitest'
import { readPdf } from '#/testing/pdf'
import { ticketPdf } from './ticket-pdf.server'

type Ticket = Parameters<typeof ticketPdf>[0]

const productNight: Ticket = {
  event: {
    title: 'Athens Product Night',
    startsAt: new Date('2027-05-07T16:00Z'),
    endsAt: new Date('2027-05-07T20:00Z'),
    timeZone: 'Europe/Athens',
    location: { kind: 'in_person', venueName: 'Technopolis', address: 'Pireos 100\nAthens' },
    org: { name: 'Northwind Events', supportEmail: 'help@northwind.example' },
  },
  ticket: {
    ticketType: 'General',
    look: 'aurora',
    admits: { kind: 'event' },
    number: 4,
    orderNumber: 1,
    token: 'token',
  },
  total: 10,
  buyer: 'Eleni Markou',
}

const northWind: Ticket = {
  ...productNight,
  event: {
    ...productNight.event,
    title: 'Βραδιά Προϊόντος στην Αθήνα',
    location: { kind: 'in_person', venueName: 'Τεχνόπολις', address: 'Πειραιώς 100, Αθήνα' },
    org: { ...productNight.event.org, name: 'Βόρειος Άνεμος' },
  },
  ticket: { ...productNight.ticket, ticketType: 'Φοιτητικό', look: 'gold' },
  buyer: 'Ελένη Μάρκου',
}

async function linesOf(ticket: Ticket) {
  const { lines } = await readPdf((await ticketPdf(ticket)).content)
  return lines.map(({ text }) => text)
}

const note = [
  'One person per code. It stops working if the buyer puts a name on this',
  'ticket: that person gets a new one by email.',
]

describe('ticketPdf', () => {
  it('shows the ticket, the Event in its own time zone and the Buyer on one A6 page', async () => {
    const file = await ticketPdf(productNight)

    expect(file).toMatchObject({
      filename: 'Ticket 4 - General.pdf',
      contentType: 'application/pdf',
    })
    const { pages, width, height, lines } = await readPdf(file.content)
    expect([pages, width, height]).toEqual([1, 298, 420])
    expect(lines.map(({ text }) => text)).toEqual([
      'NORTHWIND EVENTS',
      'GENERAL',
      '7 MAY',
      'FRI · 19:00',
      'Athens Product Night',
      'Friday 7 May 2027, 19:00 – 23:00, Athens time',
      'Technopolis, Pireos 100, Athens',
      'Ticket 4 of 10 · Bought by Eleni Markou',
      ...note,
    ])
  })

  it('shows Greek in full, its capitals without accents', async () => {
    expect(await linesOf(northWind)).toEqual([
      'ΒΟΡΕΙΟΣ ΑΝΕΜΟΣ',
      'ΦΟΙΤΗΤΙΚΟ',
      '7 MAY',
      'FRI · 19:00',
      'Βραδιά Προϊόντος στην Αθήνα',
      'Friday 7 May 2027, 19:00 – 23:00, Athens time',
      'Τεχνόπολις, Πειραιώς 100, Αθήνα',
      'Ticket 4 of 10 · Bought by Ελένη Μάρκου',
      ...note,
    ])
  })

  it.each([
    ['accented Latin', 'Zürich Crème Brûlée, Łódź & Ñandú', 'Zürich Crème Brûlée, Łódź & Ñandú'],
    ['accents typed as separate characters', 'Cafe\u0301 Αθη\u0301να', 'Café Αθήνα'],
    ['Cyrillic', 'Київ, Йога', 'Київ, Йога'],
    ['an emoji between words', 'Summer 🎉 Party', 'Summer Party'],
    ['a joined emoji with a skin tone', 'Team 👩🏽‍💻 Day', 'Team Day'],
    ['a script the font lacks', '東京 Meetup', 'Meetup'],
  ])('shows %s, leaving out only what the font lacks', async (_, title, shown) => {
    const lines = await linesOf({ ...productNight, event: { ...productNight.event, title } })

    expect(lines[4]).toBe(shown)
  })

  it('leaves out an Org, a title and a Buyer the font has no character of', async () => {
    const lines = await linesOf({
      ...productNight,
      event: {
        ...productNight.event,
        title: '東京',
        org: { ...productNight.event.org, name: '東京' },
      },
      buyer: '🎉',
    })

    expect(lines).toEqual([
      'GENERAL',
      '7 MAY',
      'FRI · 19:00',
      'Friday 7 May 2027, 19:00 – 23:00, Athens time',
      'Technopolis, Pireos 100, Athens',
      'Ticket 4 of 10',
      ...note,
    ])
  })

  it.each([
    ['words', (length: number) => 'Βραδιά Ωmega '.repeat(length).slice(0, length)],
    ['one unbroken word', (length: number) => 'W'.repeat(length)],
  ])('keeps the longest names inside the card, as %s', async (_, long) => {
    const { content } = await ticketPdf({
      event: {
        title: long(120),
        startsAt: new Date('2027-09-22T09:30Z'),
        endsAt: new Date('2027-09-23T18:30Z'),
        timeZone: 'America/Argentina/ComodRivadavia',
        location: { kind: 'in_person', venueName: long(200), address: long(500) },
        org: { ...productNight.event.org, name: long(100) },
      },
      ticket: { ...productNight.ticket, ticketType: long(120), number: 10, orderNumber: 10 },
      total: 10,
      buyer: long(100),
    })

    const { pages, lines } = await readPdf(content)
    expect(pages).toBe(1)
    expect(lines.map(({ text }) => text).join(' ')).toContain(
      'that person gets a new one by email.',
    )
    expect(lines).toContainEqual(
      expect.objectContaining({ text: expect.stringMatching(/^Order 10 · Ticket 10 of 10 · /) }),
    )
    for (const { text, size, left, right, baseline } of lines) {
      expect(left, text).toBeGreaterThanOrEqual(29.9)
      expect(right, text).toBeLessThanOrEqual(268.1)
      expect(baseline, text).toBeLessThanOrEqual(400)
      expect(size, text).toBeGreaterThanOrEqual(5)
    }
    // Nothing is drawn over another line.
    for (const [index, line] of lines.entries()) {
      const above = lines[index - 1]
      if (above && above.baseline < line.baseline)
        expect(line.baseline - above.baseline, line.text).toBeGreaterThanOrEqual(line.size)
    }
  })

  it('names the file without characters some systems refuse', async () => {
    const ticket = { ...productNight.ticket, ticketType: 'VIP/Press: "A"' }

    expect((await ticketPdf({ ...productNight, ticket })).filename).toBe(
      'Ticket 4 - VIP-Press- -A-.pdf',
    )
  })
})
