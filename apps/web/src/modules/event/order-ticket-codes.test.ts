import { call } from '@orpc/server'
import { claimTickets, completeCheckout, type EmailMessage, editTicket } from '@venuta/core'
import { InMemoryMailer } from '@venuta/core/testing'
import { schema } from '@venuta/db'
import { asc, eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import {
  createTestAuth,
  emailOf,
  newSignUp,
  personByEmail,
  sentTo,
  signedInPerson,
  signUpVerifiedAndSignIn,
} from '#/testing/auth'
import {
  addFreeTicketType,
  addSession,
  alwaysOnSale,
  buy,
  cancelTicket,
  closeDetails,
  inThreeDays,
  moveEvent,
  onDays,
  orderNamedTickets,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  past,
  placeOrder,
  register,
  showAgenda,
  wholeEvent,
} from '#/testing/event'
import { guestEmail, guestNamed } from '#/testing/guests'
import { checkoutCompleted, deliverStripeWebhook } from '#/testing/payments'
import { readPdf } from '#/testing/pdf'
import { event } from './event.router'
import { sendChangedTicket, sendOrderEmails } from './send-after-commit'

/** Each inline part’s label in this recipient’s HTML, matched by content ID. */
function labelsIn(message: EmailMessage | undefined) {
  if (!message) throw new Error('Missing email')
  const images = message.inlineImages ?? []
  return images.map(({ contentId }) => {
    const image = message.html.match(new RegExp(`<img [^>]*src="cid:${contentId}"[^>]*>`))?.[0]
    return image?.match(/alt="([^"]*)"/)?.[1]
  })
}

/** The names of this message's PDFs, each checked to be of the ticket its name says. */
async function pdfsIn(message: EmailMessage | undefined) {
  if (!message) throw new Error('Missing email')
  const names = []
  for (const { contentType, filename, content } of message.attachments ?? []) {
    if (contentType !== 'application/pdf') continue
    const [type, ticket, order] = filename
      .replace(/[.]pdf$/, '')
      .split(' - ')
      .reverse()
    const lines = (await readPdf(content)).lines.map(({ text }) => text)
    expect(lines[1]).toBe(type?.toUpperCase())
    expect(lines).toContainEqual(
      expect.stringMatching(`^${order ? `${order} · ${ticket}` : ticket} of `),
    )
    names.push(filename)
  }
  return names
}

/** The Order's number and the ticket's of each ticket `context` sees on My tickets. */
async function numbersOf(context: ORPCContext, code: string) {
  const { tickets } = await call(event.getTickets, { code }, { context })
  return tickets.map(({ orderNumber, number }) => [orderNumber, number])
}

/** A group Order's plain text from its heading down to when the Event is, links left out. */
function groupTextOf(message: EmailMessage | undefined) {
  const text = message?.text?.replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ')
  return text?.match(/(Your \d+ tickets for .*?) When /)?.[1]
}

const naming =
  'Forward each PDF to the person it is for. Or name them on Venuta: they get their own ticket by email, and we tell them if the time or place changes.'
const namingOnline =
  'Name your guests on Venuta: they get their own ticket by email, and we tell them if the time or place changes.'

describe('the list of tickets in a group Order’s confirmation', () => {
  it('shows only the Buyer’s own ticket in full, then each named one and the unnamed by Ticket Type', async () => {
    const org = await orgWithPaidTicketType()
    const buyer = await signedInPerson('Ada')
    const { checkoutId } = await buy(buyer, org, {
      tickets: [
        { ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 6 },
        { ticketTypeId: org.paidTicketTypeId, admits: wholeEvent, quantity: 4 },
      ],
    })
    // No procedure makes an Order with both named and unnamed tickets.
    const db = buyer.getDb()
    const seats = await db
      .select()
      .from(schema.registration)
      .where(eq(schema.registration.eventId, org.id))
      .orderBy(asc(schema.registration.id))
    const name = (index: number, attendeeName: string, attendeeEmail: string) =>
      db
        .update(schema.registration)
        .set({ attendeeName, attendeeEmail })
        .where(eq(schema.registration.id, seats[index]?.id ?? ''))
    await name(2, 'Grace', guestEmail('grace'))
    await name(7, 'Lin', guestEmail('lin'))
    const mailer = new InMemoryMailer()

    await deliverStripeWebhook(checkoutCompleted(org.accountId, checkoutId), mailer)

    expect(mailer.sent).toHaveLength(3)
    const [confirmation] = sentTo(mailer, await emailOf(buyer))
    expect(confirmation?.subject).toBe('Your 10 tickets for Tech Summit')
    expect(labelsIn(confirmation)).toEqual(['QR code for ticket 1: General admission, Your ticket'])
    const text = groupTextOf(confirmation)
    expect(text).toContain('This one is yours. Show its code at the entrance.')
    expect(text?.slice(text.indexOf('Your other'))).toBe(
      [
        'Your other 9 tickets',
        "Grace General admission · We're emailing them their ticket",
        "Lin VIP · We're emailing them their ticket",
        '4 General admission tickets No names yet · Attached as PDFs',
        '3 VIP tickets No names yet · Attached as PDFs',
        naming,
        'Name and send tickets',
      ].join(' '),
    )
    expect(await pdfsIn(confirmation)).toHaveLength(7)
  })

  const joinLink = 'https://meet.example.com/summit'
  const online = { location: { kind: 'online' as const, url: joinLink } }
  const attendees = [
    { name: 'Grace', email: guestEmail('grace') },
    { name: 'Lin', email: guestEmail('lin') },
  ]

  it.each([
    {
      order: 'unnamed tickets',
      input: {},
      shows: [
        '2 General admission tickets No names yet · Attached as PDFs',
        naming,
        'Name and send tickets',
      ],
    },
    {
      order: 'every ticket named',
      input: { namedTickets: true },
      shows: [
        "Grace General admission · We're emailing them their ticket",
        "Lin General admission · We're emailing them their ticket",
        'View your tickets',
      ],
    },
    {
      order: 'unnamed tickets once details have closed',
      input: { closed: true },
      shows: ['2 General admission tickets No names yet · Attached as PDFs', 'View your tickets'],
    },
    {
      order: 'unnamed tickets for an online Event',
      input: online,
      shows: ['2 General admission tickets No names yet', namingOnline, 'Name and send tickets'],
    },
  ])('shows only the list for $order, none the Buyer’s', async ({ order, input, shows }) => {
    const { closed, ...settings } = { closed: false, ...input }
    const named = 'namedTickets' in settings
    const org = await orgWithPublishedEvent(settings)
    if (closed) {
      await closeDetails(org, 7)
      await moveEvent(org.owner, org.id, inThreeDays())
    }
    const mailer = new InMemoryMailer()
    const buyer = { ...(await signedInPerson('Ada')), mailer }
    const line = { ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 2 }
    if (!named) await register(buyer, org.code)
    mailer.clear()

    await placeOrder(buyer, {
      code: org.code,
      tickets: [named ? { ...line, attendees } : line],
      repeat: !named,
    })

    const [confirmation] = sentTo(mailer, await emailOf(buyer))
    expect(labelsIn(confirmation), order).toEqual([])
    expect(groupTextOf(confirmation)).toBe(['Your 2 tickets for Tech Summit', ...shows].join(' '))
  })

  it('lists two Ticket Types with the same name apart, each in its own look', async () => {
    const org = await orgWithPublishedEvent()
    const mailer = new InMemoryMailer()
    const buyer = { ...(await signedInPerson('Ada')), mailer }
    const tickets = [
      { ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 1 },
      { ticketTypeId: (await addFreeTicketType(org)).id, admits: wholeEvent, quantity: 1 },
      { ticketTypeId: (await addFreeTicketType(org)).id, admits: wholeEvent, quantity: 2 },
    ]

    await placeOrder(buyer, { code: org.code, tickets })

    const [confirmation] = mailer.sent
    expect(groupTextOf(confirmation)).toContain(
      '1 VIP ticket No name yet · Attached as a PDF 2 VIP tickets No names yet · Attached as PDFs',
    )
    // Aurora on the Buyer's ticket, then gold and frost in the list.
    expect(confirmation?.html.match(/#3bcabb|#f1b638|#b9d2e2/g)).toEqual([
      '#3bcabb',
      '#f1b638',
      '#b9d2e2',
    ])
  })

  it('doesn’t say it emailed someone else a ticket named with the Buyer’s own email', async () => {
    const org = await orgWithPaidTicketType({ namedTickets: true })
    const buyer = await signedInPerson('Ada')
    const email = await emailOf(buyer)
    const { checkoutId } = await buy(buyer, org, {
      tickets: [
        {
          ticketTypeId: org.paidTicketTypeId,
          admits: wholeEvent,
          quantity: 2,
          attendees: [{ name: 'Ada', email }, ...attendees.slice(0, 1)],
        },
      ],
    })
    await buyer
      .getDb()
      .update(schema.registration)
      .set({ personId: null })
      .where(eq(schema.registration.attendeeEmail, email))
    const mailer = new InMemoryMailer()

    await deliverStripeWebhook(checkoutCompleted(org.accountId, checkoutId), mailer)

    expect(mailer.sent).toHaveLength(2)
    expect(groupTextOf(sentTo(mailer, email)[0])).toBe(
      "Your 2 tickets for Tech Summit Ada VIP Grace VIP · We're emailing them their ticket View your tickets",
    )
  })

  it('has the join link with the Buyer’s own ticket and the button to name the other', async () => {
    const org = await orgWithPublishedEvent(online)
    const mailer = new InMemoryMailer()
    const buyer = { ...(await signedInPerson('Ada')), mailer }
    const tickets = [{ ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 2 }]

    await placeOrder(buyer, { code: org.code, tickets })

    const [confirmation] = mailer.sent
    const text = groupTextOf(confirmation)
    expect(text).toContain('This one is yours. Join from the link below when it starts.')
    expect(text?.slice(text.indexOf('Join online'))).toBe(
      `Join online Your other ticket 1 General admission ticket No name yet ${namingOnline} Name and send tickets`,
    )
    expect(confirmation?.html).toMatch(
      new RegExp(`<a href="${joinLink}"(?:(?!</a>)[^])*Join online`),
    )
  })

  it('shows the code of an Order’s only ticket, unnamed, and attaches its PDF', async () => {
    const org = await orgWithPublishedEvent()
    const mailer = new InMemoryMailer()
    const buyer = { ...(await signedInPerson('Ada')), mailer }
    const tickets = [{ ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 1 }]
    await placeOrder(buyer, { code: org.code, tickets })
    mailer.clear()

    await placeOrder(buyer, { code: org.code, tickets, repeat: true })

    const [confirmation] = mailer.sent
    expect(confirmation?.subject).toBe("You're going to Tech Summit")
    expect(labelsIn(confirmation)).toEqual(['QR code for ticket 1: General admission, Unnamed'])
    expect(await pdfsIn(confirmation)).toEqual(['Order 2 - Ticket 1 - General admission.pdf'])
  })
})

describe('ticket codes in Order emails', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("sends each named seat's code to its Attendee and the Buyer only their own on a free Order", async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const mailer = new InMemoryMailer()
    const buyer = { ...(await signedInPerson('Ada')), mailer }
    const buyerEmail = await emailOf(buyer)
    const attendees = [
      { name: 'Ada', email: buyerEmail },
      { name: 'Grace', email: guestEmail('grace') },
      { name: 'Lin', email: guestEmail('lin') },
    ]
    const tickets = [{ ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 3, attendees }]

    await placeOrder(buyer, { code: org.code, tickets })

    expect(labelsIn(sentTo(mailer, buyerEmail)[0])).toEqual([
      'QR code for ticket 1: General admission, Your ticket',
    ])
    expect(labelsIn(sentTo(mailer, guestEmail('grace'))[0])).toEqual([
      'QR code for ticket 2: General admission, Grace',
    ])
    expect(labelsIn(sentTo(mailer, guestEmail('lin'))[0])).toEqual([
      'QR code for ticket 3: General admission, Lin',
    ])
    expect(mailer.sent).toHaveLength(3)
    expect(await Promise.all(mailer.sent.map(pdfsIn))).toEqual([[], [], []])
  })

  it('attaches a PDF of each unnamed ticket to the confirmation, numbered as on My tickets', async () => {
    const org = await orgWithPublishedEvent()
    const mailer = new InMemoryMailer()
    const buyer = { ...(await signedInPerson('Ada')), mailer }
    const line = (ticketTypeId: string, quantity: number) => ({
      ticketTypeId,
      admits: wholeEvent,
      quantity,
    })
    const vip = await addFreeTicketType(org)

    await placeOrder(buyer, {
      code: org.code,
      tickets: [line(vip.id, 2), line(org.ticketTypeId, 1)],
    })

    const [confirmation] = mailer.sent
    expect(await pdfsIn(confirmation)).toEqual([
      'Ticket 2 - VIP.pdf',
      'Ticket 3 - General admission.pdf',
    ])
    expect(labelsIn(confirmation)).toEqual(['QR code for ticket 1: VIP, Your ticket'])
    const { tickets } = await call(event.getTickets, { code: org.code }, { context: buyer })
    expect(tickets.map((ticket) => ticket.ticketType)).toEqual(['VIP', 'VIP', 'General admission'])
    expect(mailer.sent).toHaveLength(1)
  })

  it('lists in each PDF the Sessions of its own ticket, and none while the agenda is hidden', async () => {
    const org = await orgWithPublishedEvent()
    const pricing = await addSession(org, 'Pricing', { room: 'Room 2', places: 3 })
    const interviews = await addSession(org, 'Interviews')
    await addSession(org, 'Closing', { startsAt: '16:00', endsAt: '17:00' })
    await showAgenda(org)
    const mailer = new InMemoryMailer()
    const buyer = { ...(await signedInPerson('Ada')), mailer }
    const line = { ticketTypeId: org.ticketTypeId, admits: wholeEvent }
    const sessionsInPdfs = async (message: EmailMessage | undefined) =>
      Promise.all(
        (message?.attachments ?? [])
          .filter(({ contentType }) => contentType === 'application/pdf')
          .map(async ({ content }) => {
            if ((await readPdf(content)).pages === 1) return []
            const texts = (await readPdf(content, 2)).lines.map(({ text }) => text)
            return texts.slice(texts.indexOf('Wednesday 20 May') + 1)
          }),
      )

    await placeOrder(buyer, {
      code: org.code,
      tickets: [{ ...line, quantity: 3, sessions: [[pricing], [interviews], [pricing]] }],
    })
    await showAgenda(org, false)
    await placeOrder(buyer, { code: org.code, tickets: [{ ...line, quantity: 1 }], repeat: true })

    const [first, second] = mailer.sent
    expect(await sessionsInPdfs(first)).toEqual([
      ['10:00 – 11:00', 'Interviews'],
      ['10:00 – 11:00', 'Room 2', 'Pricing'],
    ])
    expect(await sessionsInPdfs(second)).toEqual([[]])
  })

  /** A three-day Event that names every ticket, with a ticket for its second day, which has Sessions. */
  async function orgWithDaySessions({ places }: { places: number | null }) {
    const org = await orgWithPublishedEvent({ endsAt: '2099-05-22T17:00', namedTickets: true })
    const admits = onDays('2099-05-21')
    const { id: ticketTypeId } = await addFreeTicketType(org, null, { name: 'Thursday', admits })
    const pricing = await addSession(org, 'Pricing', { day: 2, room: 'Room 2', places })
    const interviews = await addSession(org, 'Interviews', { day: 2 })
    await showAgenda(org)
    return { ...org, line: { ticketTypeId, admits }, pricing, interviews }
  }

  /** The message's plain text on one line, links left out. */
  const textOf = (message: EmailMessage | undefined) =>
    message?.text?.replace(/\s*https?:\/\/\S+/g, '').replace(/\s+/g, ' ')
  const signIn = 'Sign in with this email address to see and change yours.'
  const newCode = "You'll get a new code, and this one stops working."

  it('tells a guest and the Buyer the days and Sessions of each ticket, also once it is someone else’s or claimed', async () => {
    const org = await orgWithDaySessions({ places: 5 })
    const mailer = new InMemoryMailer()
    const buyer = { ...(await signedInPerson('Ada')), mailer }
    const [grace, lin] = [guestNamed('Grace'), guestNamed('Lin')]
    await placeOrder(buyer, {
      code: org.code,
      tickets: [
        {
          ...org.line,
          quantity: 2,
          attendees: [grace, lin],
          sessions: [[org.pricing], [org.interviews]],
        },
      ],
    })

    const [confirmation] = sentTo(mailer, await emailOf(buyer))
    expect(groupTextOf(confirmation)).toContain(
      [
        "Grace Thursday · We're emailing them their ticket Thu 21 May Thu 21 May, 10:00 · Pricing · Room 2",
        "Lin Thursday · We're emailing them their ticket Thu 21 May Thu 21 May, 10:00 · Interviews",
        'Sessions can change. The current ones are in My tickets',
      ].join(' '),
    )
    const pricing = 'Sessions Thu 21 May 10:00 – 11:00 Pricing · Room 2'
    const invitation = textOf(sentTo(mailer, grace.email)[0])
    expect(invitation).toContain('When Thu 21 May The event: Wednesday 20 May 2099, 09:00 –')
    expect(invitation).toContain(`${pricing} Some Sessions need a place. ${signIn} ${newCode}`)

    const { tickets } = await call(event.getTickets, { code: org.code }, { context: buyer })
    const seat = tickets.find(({ attendeeName }) => attendeeName === 'Grace')
    if (!seat?.edit) throw new Error('No editable ticket')
    const max = newSignUp('Max')
    await call(
      event.editTicket,
      {
        ...{ code: org.code, registrationId: seat.id, version: seat.edit.version, answers: [] },
        attendee: { name: max.name, email: max.email },
      },
      { context: buyer },
    )
    expect(textOf(sentTo(mailer, max.email)[0])).toContain(`${pricing} Some Sessions need a place.`)
    const services = createTestAuth()
    await signUpVerifiedAndSignIn(services.auth, services.mailer, max)
    const claimed = sentTo(services.mailer, max.email).find(({ subject }) =>
      subject.includes('new ticket code'),
    )
    expect(textOf(claimed)).toContain(
      `${pricing} Sessions can change. The current ones are in My tickets`,
    )
    expect(textOf(claimed)).not.toContain(signIn)
  })

  it.each([
    ['without a limit', null, true, `Sessions can change. ${signIn} ${newCode}`],
    ['of a hidden agenda', 5, false, 'Want it on your tickets page? Sign in with this email'],
  ])('tells a guest about Sessions %s only what is true', async (_, places, shown, line) => {
    const org = await orgWithDaySessions({ places })
    await addSession(org, 'Closing', { day: 2, startsAt: '16:00', endsAt: '17:00', places })
    await showAgenda(org, shown)
    const mailer = new InMemoryMailer()
    const buyer = { ...(await signedInPerson('Ada')), mailer }
    const grace = guestNamed('Grace')
    await placeOrder(buyer, {
      code: org.code,
      tickets: [{ ...org.line, quantity: 1, attendees: [grace] }],
    })

    const texts = mailer.sent.map(textOf)
    expect(textOf(sentTo(mailer, grace.email)[0])).toContain(line)
    expect(texts.map((text) => text?.includes('Closing'))).toEqual([shown, shown])
  })

  it('lists unnamed tickets of one Ticket Type apart when their Sessions differ', async () => {
    const org = await orgWithPublishedEvent()
    const pricing = await addSession(org, 'Pricing')
    const interviews = await addSession(org, 'Interviews')
    await showAgenda(org)
    const mailer = new InMemoryMailer()
    const buyer = { ...(await signedInPerson('Ada')), mailer }
    const sessions = [[pricing], [interviews], [pricing], [interviews]]
    await placeOrder(buyer, {
      code: org.code,
      tickets: [{ ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 4, sessions }],
    })

    expect(groupTextOf(mailer.sent[0])).toContain(
      [
        'Your other 3 tickets',
        '2 General admission tickets No names yet · Attached as PDFs Wed 20 May, 10:00 · Interviews',
        '1 General admission ticket No name yet · Attached as a PDF Wed 20 May, 10:00 · Pricing',
      ].join(' '),
    )
  })

  it('attaches a PDF of every ticket of a later Order, saying which Order it is as My tickets does', async () => {
    const org = await orgWithPublishedEvent()
    const mailer = new InMemoryMailer()
    const buyer = { ...(await signedInPerson('Ada')), mailer }
    const tickets = [{ ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 2 }]
    // Neither another Buyer's Order nor one for another Event counts.
    await register(await signedInPerson('Lin'), org.code)
    await register(buyer, (await orgWithPublishedEvent()).code)
    mailer.clear()
    await placeOrder(buyer, { code: org.code, tickets })
    expect(await pdfsIn(mailer.sent[0])).toEqual(['Ticket 2 - General admission.pdf'])
    mailer.clear()

    await placeOrder(buyer, { code: org.code, tickets, repeat: true })

    expect(await pdfsIn(mailer.sent[0])).toEqual([
      'Order 2 - Ticket 1 - General admission.pdf',
      'Order 2 - Ticket 2 - General admission.pdf',
    ])
    expect(await numbersOf(buyer, org.code)).toEqual([
      [1, 1],
      [1, 2],
      [2, 1],
      [2, 2],
    ])
  })

  it('numbers no ticket of an Order of one, only the Order when there are several', async () => {
    const org = await orgWithPublishedEvent()
    const buyer = await signedInPerson('Ada')
    const tickets = [{ ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 1 }]
    await placeOrder(buyer, { code: org.code, tickets })
    expect(await numbersOf(buyer, org.code)).toEqual([[null, null]])

    await placeOrder(buyer, { code: org.code, tickets, repeat: true })

    expect(await numbersOf(buyer, org.code)).toEqual([
      [1, null],
      [2, null],
    ])
  })

  it('keeps every number once a ticket is named, claimed and cancelled, and emails its codes without one', async () => {
    const org = await orgWithPublishedEvent()
    const mailer = new InMemoryMailer()
    const buyer = { ...(await signedInPerson('Ada')), mailer }
    const tickets = [{ ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 4 }]
    await placeOrder(buyer, { code: org.code, tickets })
    const before = (await call(event.getTickets, { code: org.code }, { context: buyer })).tickets
    const [, second, third] = before
    if (!second?.edit || !third) throw new Error('No tickets')
    const grace = { ...(await signedInPerson('Grace')), mailer }
    const attendee = { name: 'Grace', email: await emailOf(grace) }
    const { version } = second.edit
    mailer.clear()

    await call(
      event.editTicket,
      { code: org.code, registrationId: second.id, version, attendee, answers: [] },
      { context: buyer },
    )
    expect(await numbersOf(grace, org.code)).toEqual([[null, null]])
    await cancelTicket(buyer, org.code, third.id)

    const after = (await call(event.getTickets, { code: org.code }, { context: buyer })).tickets
    expect(after).toMatchObject([
      { number: 1, own: true },
      { number: 2, attendeeName: 'Grace', claimed: true },
      { number: 3, cancelled: true },
      { number: 4 },
    ])
    expect(after.map(({ id }) => id)).toEqual(before.map(({ id }) => id))
    expect(sentTo(mailer, attendee.email).map(labelsIn)).toEqual([
      ['QR code: General admission, Grace'],
      ['QR code: General admission, Your ticket'],
    ])
  })

  it('numbers a paid Order’s tickets as My tickets does, also once a Ticket Type is renamed', async () => {
    const org = await orgWithPaidTicketType()
    const buyer = await signedInPerson('Ada')
    const { checkoutId } = await buy(buyer, org, {
      tickets: [
        { ticketTypeId: org.paidTicketTypeId, admits: wholeEvent, quantity: 4 },
        { ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 4 },
      ],
    })
    const mailer = new InMemoryMailer()

    const registered = await completeCheckout(buyer.getDb(), {
      accountId: org.accountId,
      checkoutId,
      paymentId: `pi_${checkoutId}`,
      invoiceId: null,
    })
    if (!registered) throw new Error('No completed Order')
    await sendOrderEmails({ ...buyer, db: buyer.getDb(), mailer }, 'Registration email', registered)

    const types = await call(
      event.ticketTypes,
      { orgSlug: org.slug, code: org.code },
      { context: org.owner },
    )
    const vip = types.find(({ id }) => id === org.paidTicketTypeId)
    if (!vip) throw new Error('No Ticket Type')
    await call(
      event.updateTicketType,
      {
        orgSlug: org.slug,
        code: org.code,
        ticketTypeId: vip.id,
        version: vip.version,
        ticketType: { ...vip, ...alwaysOnSale, name: 'Zone A' },
      },
      { context: org.owner },
    )
    const { tickets } = await call(event.getTickets, { code: org.code }, { context: buyer })
    expect(registered.tickets.map(({ id }) => id)).toEqual(tickets.map(({ id }) => id))
    expect(tickets.map(({ number }) => number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(await pdfsIn(mailer.sent[0])).toEqual([
      ...[2, 3, 4].map((number) => `Ticket ${number} - VIP.pdf`),
      ...[5, 6, 7, 8].map((number) => `Ticket ${number} - General admission.pdf`),
    ])
  })

  it.each([
    true,
    false,
  ])('sends each paid seat once across retries (Buyer attending: %s)', async (attending) => {
    const org = await orgWithPaidTicketType({ namedTickets: true })
    const mailer = new InMemoryMailer()
    const buyer = await signedInPerson('Ada')
    const grace = newSignUp('Grace')
    const attendees = [
      { name: 'Grace', email: grace.email },
      { name: 'Lin', email: guestEmail('lin') },
    ]
    if (attending) attendees.push({ name: 'Ada', email: await emailOf(buyer) })
    const checkout = await buy({ ...buyer, mailer }, org, {
      tickets: [
        {
          ticketTypeId: org.paidTicketTypeId,
          admits: wholeEvent,
          quantity: attendees.length,
          attendees,
        },
      ],
    })
    expect(mailer.sent).toHaveLength(0)
    // Grace claims her ticket while it is still pending, which gives it a new code.
    const services = createTestAuth()
    await signUpVerifiedAndSignIn(services.auth, services.mailer, grace)
    const delivery = checkoutCompleted(org.accountId, checkout.checkoutId)

    await deliverStripeWebhook(delivery, mailer)
    await deliverStripeWebhook(delivery, mailer)

    const [confirmation] = sentTo(mailer, await emailOf(buyer))
    expect(confirmation?.text).toContain('Grace')
    if (!attending) expect(confirmation?.attachments).toBeUndefined()
    expect(labelsIn(confirmation)).toEqual(
      attending ? [expect.stringMatching(/VIP, Your ticket$/)] : [],
    )
    expect(labelsIn(sentTo(mailer, grace.email)[0])).toEqual([expect.stringMatching(/VIP, Grace$/)])
    // Hers is claimed already, so signing in won't replace its code.
    expect(sentTo(mailer, grace.email)[0]?.text).not.toContain('this one stops working')
    expect(sentTo(mailer, guestEmail('lin'))[0]?.text).toContain('this one stops working')
    expect(labelsIn(sentTo(mailer, guestEmail('lin'))[0])).toEqual([
      expect.stringMatching(/VIP, Lin$/),
    ])
    expect(mailer.sent).toHaveLength(3)
  })

  it('withholds the confirmation and unnamed codes from a stale Buyer address after commit', async () => {
    const org = await orgWithPaidTicketType()
    const buyer = await signedInPerson('Ada')
    const { checkoutId } = await buy(buyer, org, {
      tickets: [{ ticketTypeId: org.paidTicketTypeId, admits: wholeEvent, quantity: 2 }],
    })
    const db = buyer.getDb()
    const registered = await completeCheckout(db, {
      accountId: org.accountId,
      checkoutId,
      paymentId: `pi_${checkoutId}`,
      invoiceId: null,
    })
    if (!registered) throw new Error('No completed Order')
    await db
      .update(schema.person)
      .set({ email: newSignUp().email })
      .where(eq(schema.person.id, registered.buyer.id))
    const mailer = new InMemoryMailer()

    await sendOrderEmails({ ...buyer, db: buyer.getDb(), mailer }, 'Registration email', registered)

    expect(mailer.sent).toHaveLength(0)
  })

  it('excludes the stored Attendee address when it no longer belongs to the claimant', async () => {
    const org = await orgWithPaidTicketType({ namedTickets: true })
    const buyer = await signedInPerson('Ada')
    const grace = newSignUp('Grace')
    const attendees = [{ name: grace.name, email: grace.email }]
    const checkout = await buy(buyer, org, {
      tickets: [{ ticketTypeId: org.paidTicketTypeId, admits: wholeEvent, quantity: 1, attendees }],
    })
    const services = createTestAuth()
    await signUpVerifiedAndSignIn(services.auth, services.mailer, grace)
    await services.db
      .update(schema.person)
      .set({ email: newSignUp().email })
      .where(eq(schema.person.email, grace.email))
    const mailer = new InMemoryMailer()

    await deliverStripeWebhook(checkoutCompleted(org.accountId, checkout.checkoutId), mailer)

    expect(mailer.sent).toHaveLength(1)
    expect(labelsIn(sentTo(mailer, await emailOf(buyer))[0])).toEqual([])
  })

  const original = guestNamed('Grace')
  const other = guestNamed('Lin')
  it.each([
    { change: 'cancellation', replacements: [] },
    { change: 'reassignment', replacements: [other] },
    { change: 'reassignment back to the original address', replacements: [other, original] },
  ])('skips an obsolete invitation after $change during confirmation', async ({ replacements }) => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const buyer = await signedInPerson('Ada')
    const buyerEmail = await emailOf(buyer)
    const tickets = [
      { ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 1, attendees: [original] },
    ]
    const mailer = new (class extends InMemoryMailer {
      override async send(message: EmailMessage) {
        await super.send(message)
        if (message.to[0]?.email !== buyerEmail) return
        const viewer = await call(event.getTickets, { code: org.code }, { context: buyer })
        const seat = viewer.tickets[0]
        if (!seat?.edit) throw new Error('No editable seat')
        if (!replacements.length) await cancelTicket(buyer, org.code, seat.id)
        let version = seat.edit.version
        for (const attendee of replacements) {
          const saved = await call(
            event.editTicket,
            { code: org.code, registrationId: seat.id, version, attendee, answers: [] },
            { context: { ...buyer, mailer: this } },
          )
          version = saved.version
        }
      }
    })()

    await placeOrder({ ...buyer, mailer }, { code: org.code, tickets })

    expect(mailer.sent.map((message) => message.to[0]?.email)).toEqual([
      buyerEmail,
      ...replacements.map(({ email }) => email),
    ])
  })

  it('skips a superseded assignment and a claim whose address changed before delivery', async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    await orderNamedTickets(org, [original])
    const db = org.owner.getDb()
    const buyer = await personByEmail(db, await emailOf(org.owner))
    const guest = await personByEmail(db, await emailOf(await signedInPerson('Lin')))
    const [seat] = await db
      .select()
      .from(schema.registration)
      .where(eq(schema.registration.eventId, org.id))
    if (!buyer || !guest || !seat) throw new Error('Missing ticket or Person')
    const edit = await editTicket(db, org.code, seat.id, buyer, seat.version, {
      attendee: guest,
      answers: [],
    })
    if (!edit?.ok || !edit.value.change) throw new Error('Missing assignment')
    const [claim] = await claimTickets(db, guest.id, guest.email)
    if (!claim) throw new Error('Missing claim')
    const delivery = { ...org.owner, db, mailer: new InMemoryMailer() }
    await sendChangedTicket(delivery, edit.value.change)
    await db
      .update(schema.person)
      .set({ email: newSignUp().email })
      .where(eq(schema.person.id, guest.id))
    await sendChangedTicket(delivery, claim)
    expect(delivery.mailer.sent).toEqual([])
  })

  const noCodes = {
    'an online Event': async (mailer: InMemoryMailer) => {
      const org = await orgWithPublishedEvent({
        namedTickets: true,
        location: { kind: 'online', url: 'https://meet.example.com/summit' },
      })
      const buyer = { ...(await signedInPerson('Ada')), mailer }
      const attendees = [
        { name: 'Ada', email: await emailOf(buyer) },
        { name: 'Grace', email: guestEmail('grace') },
      ]
      await placeOrder(buyer, {
        code: org.code,
        tickets: [{ ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 2, attendees }],
      })
      return 2
    },
    'unnamed tickets for an online Event': async (mailer: InMemoryMailer) => {
      const org = await orgWithPublishedEvent({
        location: { kind: 'online', url: 'https://meet.example.com/summit' },
      })
      const buyer = { ...(await signedInPerson('Ada')), mailer }
      const tickets = [{ ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 2 }]
      await placeOrder(buyer, { code: org.code, tickets })
      return 1
    },
    'a payment that arrives after the Event ended': async (mailer: InMemoryMailer) => {
      const org = await orgWithPaidTicketType()
      const checkout = await buy(await signedInPerson('Ada'), org)
      await moveEvent(org.owner, org.id, past)
      await deliverStripeWebhook(checkoutCompleted(org.accountId, checkout.checkoutId), mailer)
      return 1
    },
  }

  it.each(Object.entries(noCodes))('sends no code for %s', async (_, arrange) => {
    const mailer = new InMemoryMailer()

    const emails = await arrange(mailer)

    expect(mailer.sent).toHaveLength(emails)
    expect(mailer.sent.flatMap((message) => message.inlineImages ?? [])).toEqual([])
    expect((await Promise.all(mailer.sent.map(pdfsIn))).flat()).toEqual([])
  })

  it('keeps payment final, sends the guest code and omits provider details when confirmation fails', async () => {
    const org = await orgWithPaidTicketType({ namedTickets: true })
    const buyer = await signedInPerson('Ada')
    const email = await emailOf(buyer)
    const attendees = [
      { name: 'Ada', email },
      { name: 'Grace', email: guestEmail('grace') },
    ]
    const checkout = await buy(buyer, org, {
      tickets: [{ ticketTypeId: org.paidTicketTypeId, admits: wholeEvent, quantity: 2, attendees }],
    })
    const mailer = new (class extends InMemoryMailer {
      override async send(message: EmailMessage) {
        if (message.to[0]?.email === email) throw new Error('sensitive provider response')
        await super.send(message)
      }
    })()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const delivery = checkoutCompleted(org.accountId, checkout.checkoutId)

    const response = await deliverStripeWebhook(delivery, mailer)
    await deliverStripeWebhook(delivery, mailer)

    expect(response.status).toBe(200)
    const { viewer } = await call(event.getPublished, { code: org.code }, { context: buyer })
    expect(viewer?.registered).toBe(true)
    expect(viewer?.paid).toBe(true)
    expect(sentTo(mailer, guestEmail('grace')).map(labelsIn)).toEqual([
      [expect.stringMatching(/VIP, Grace$/)],
    ])
    expect(log).toHaveBeenCalledOnce()
    expect(log.mock.calls.flat().map(String).join(' ')).not.toContain('sensitive provider response')
  })

  it("keeps the Order and logs the guest's seat, never its code, when their email fails", async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const mailer = new InMemoryMailer()
    const buyer = { ...(await signedInPerson('Ada')), mailer }
    const attendees = [{ name: 'Grace', email: guestEmail('grace') }]
    mailer.failFor(guestEmail('grace'))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    await placeOrder(buyer, {
      code: org.code,
      tickets: [{ ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 1, attendees }],
    })

    const [seat] = await org.owner
      .getDb()
      .select()
      .from(schema.registration)
      .where(eq(schema.registration.eventId, org.id))
    expect(seat?.status).toBe('active')
    expect(sentTo(mailer, await emailOf(buyer))).toHaveLength(1)
    expect(log).toHaveBeenCalledWith(expect.stringContaining(org.code), [
      { id: seat?.id, cause: 'rejected', status: 422 },
    ])
    expect(JSON.stringify(log.mock.calls)).not.toContain(seat?.checkInToken)
  })
})
