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
    sessions: [],
  },
  total: 10,
  buyer: 'Eleni Markou',
  url: 'https://venuta.example/my-tickets?event=x',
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
      url: productNight.url,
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

  const conference = {
    ...productNight.event,
    title: 'Founders Summit',
    startsAt: new Date('2027-05-07T16:00Z'),
    endsAt: new Date('2027-05-09T17:00Z'),
  }
  const session = (day: number, startsAt: string, endsAt: string, title: string) => ({
    ...{ id: title, day, startsAt, endsAt, title, room: 'Room 2' },
  })
  const workshop = session(2, '10:00', '11:30', 'Pricing workshop')
  const party = { ...session(3, '23:00', '01:00', 'Closing party'), room: null }

  it.each([
    ['its one day', [2], ['8 MAY', 'SAT'], 'Sat 8 May, Athens time'],
    ['its days', [1, 3], ['7–9 MAY', '19:00'], 'Fri 7 May and Sun 9 May, Athens time'],
  ])('shows a day ticket with %s in place of the Event’s', async (_, days, header, when) => {
    const ticket = { ...productNight.ticket, admits: { kind: 'days' as const, days } }
    const lines = await linesOf({ ...productNight, event: conference, ticket })

    expect(lines.slice(2, 4)).toEqual(header)
    expect(lines[5]).toBe(when)
  })

  it('shows all the dates of a ticket for many separate days', async () => {
    const days = [1, 3, 5, 8, 10, 12, 15, 17, 19, 22, 24, 26]
    const course = {
      ...conference,
      startsAt: new Date('2027-10-04T07:00Z'),
      endsAt: new Date('2027-10-29T14:00Z'),
    }
    const ticket = { ...productNight.ticket, admits: { kind: 'days' as const, days } }
    const lines = await linesOf({ ...productNight, event: course, ticket })

    expect(lines.slice(5, -4).join(' ')).toBe(
      'Mon 4 Oct, Wed 6 Oct, Fri 8 Oct, Mon 11 Oct, Wed 13 Oct, Fri 15 Oct, Mon 18 Oct, Wed 20 Oct, Fri 22 Oct, Mon 25 Oct, Wed 27 Oct, and Fri 29 Oct, Athens time',
    )
  })

  it('lists the ticket’s Sessions by day on a second page, which the first points to', async () => {
    const ticket = { ...productNight.ticket, sessions: [workshop, party] }
    const summit = { ...productNight, event: conference, ticket }

    expect(await linesOf(summit)).toContain('2 Sessions, listed on the next page')
    const { lines, links } = await readPdf((await ticketPdf(summit)).content, 2)
    expect(links).toEqual([productNight.url])
    expect(lines.map(({ text }) => text)).toEqual([
      ...['FOUNDERS SUMMIT', 'SESSIONS'],
      'Sessions can change after this was sent. Whoever bought the ticket sees',
      'the current ones in My tickets.',
      ...['Saturday 8 May', '10:00 – 11:30', 'Room 2', 'Pricing workshop'],
      ...['Sunday 9 May', '23:00 – 01:00', 'Closing party'],
    ])
  })

  it('names the dates of its Sessions on a ticket for a number of them', async () => {
    const admits = { kind: 'sessions' as const, count: 2 }
    const ticket = { ...productNight.ticket, admits, sessions: [workshop, party] }

    const lines = await linesOf({ ...productNight, event: conference, ticket })

    expect(lines.slice(2, 4)).toEqual(['8–9 MAY', 'SAT–SUN'])
    expect(lines).toContain('Sat 8 May and Sun 9 May, Athens time')
  })

  it('continues on more pages, each Session whole, inside the card and below its day', async () => {
    const titles = Array.from({ length: 25 }, (_, index) => `Talk ${index + 1}`)
    const longest = { ...session(1, '10:00', '11:00', 'W'.repeat(200)), room: 'W'.repeat(120) }
    const sessions = [longest, ...titles.map((title) => session(2, '12:00', '13:00', title))]
    const ticket = { ...productNight.ticket, sessions }
    const { content } = await ticketPdf({ ...productNight, event: conference, ticket })

    const { pages } = await readPdf(content)
    const shown = []
    for (let page = 2; page <= pages; page++) {
      const { lines } = await readPdf(content, page)
      expect(lines.map(({ text }) => text)).toContain('Saturday 8 May')
      shown.push(...lines)
    }
    expect(pages).toBe(3)
    const texts = shown.map(({ text }) => text)
    expect(texts.filter((text) => text.startsWith('Talk'))).toEqual(titles)
    expect(texts.filter((text) => /^W+$/.test(text)).join('')).toHaveLength(320)
    for (const { text, left, right, baseline } of shown) {
      expect(left, text).toBeGreaterThanOrEqual(29.9)
      expect(right, text).toBeLessThanOrEqual(268.1)
      expect(baseline, text).toBeLessThanOrEqual(396)
    }
  })

  it('names the file without characters some systems refuse', async () => {
    const ticket = { ...productNight.ticket, ticketType: 'VIP/Press: "A"' }

    expect((await ticketPdf({ ...productNight, ticket })).filename).toBe(
      'Ticket 4 - VIP-Press- -A-.pdf',
    )
  })
})
