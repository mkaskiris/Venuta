import { call } from '@orpc/server'
import { claimTickets, completeCheckout, type EmailMessage, editTicket } from '@venuta/core'
import { InMemoryMailer } from '@venuta/core/testing'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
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
  buy,
  cancelTicket,
  moveEvent,
  orderNamedTickets,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  past,
} from '#/testing/event'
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
    const [ticket, type] = filename.replace(/[.]pdf$/, '').split(' - ')
    const lines = (await readPdf(content)).lines.map(({ text }) => text)
    expect(lines[1]).toBe(type?.toUpperCase())
    expect(lines).toContainEqual(expect.stringMatching(`^${ticket} of `))
    names.push(filename)
  }
  return names
}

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
      { name: 'Grace', email: 'grace@example.com' },
      { name: 'Lin', email: 'lin@example.com' },
    ]
    const tickets = [{ ticketTypeId: org.ticketTypeId, quantity: 3, attendees }]

    await call(event.register, { code: org.code, tickets }, { context: buyer })

    expect(labelsIn(sentTo(mailer, buyerEmail)[0])).toEqual([
      'QR code for ticket 1: General admission, Your ticket',
    ])
    expect(labelsIn(sentTo(mailer, 'grace@example.com')[0])).toEqual([
      'QR code for ticket 2: General admission, Grace',
    ])
    expect(labelsIn(sentTo(mailer, 'lin@example.com')[0])).toEqual([
      'QR code for ticket 3: General admission, Lin',
    ])
    expect(mailer.sent).toHaveLength(3)
    expect(await Promise.all(mailer.sent.map(pdfsIn))).toEqual([[], [], []])
  })

  it('attaches a PDF of each unnamed ticket to the confirmation, numbered as on My tickets', async () => {
    const org = await orgWithPublishedEvent()
    const mailer = new InMemoryMailer()
    const buyer = { ...(await signedInPerson('Ada')), mailer }
    const line = (ticketTypeId: string, quantity: number) => ({ ticketTypeId, quantity })
    const vip = await addFreeTicketType(org)

    await call(
      event.register,
      { code: org.code, tickets: [line(vip.id, 2), line(org.ticketTypeId, 1)] },
      { context: buyer },
    )

    const [confirmation] = mailer.sent
    expect(await pdfsIn(confirmation)).toEqual([
      'Ticket 2 - VIP.pdf',
      'Ticket 3 - General admission.pdf',
    ])
    expect(confirmation?.inlineImages).toHaveLength(3)
    const { tickets } = await call(event.getTickets, { code: org.code }, { context: buyer })
    expect(tickets.map((ticket) => ticket.ticketType)).toEqual(['VIP', 'VIP', 'General admission'])
    expect(mailer.sent).toHaveLength(1)
  })

  it('attaches a PDF of every ticket of a later Order without one of the Buyer’s own', async () => {
    const org = await orgWithPublishedEvent()
    const mailer = new InMemoryMailer()
    const buyer = { ...(await signedInPerson('Ada')), mailer }
    const tickets = [{ ticketTypeId: org.ticketTypeId, quantity: 2 }]
    await call(event.register, { code: org.code, tickets }, { context: buyer })
    mailer.clear()

    await call(event.register, { code: org.code, tickets, additional: true }, { context: buyer })

    expect(await pdfsIn(mailer.sent[0])).toEqual([
      'Ticket 1 - General admission.pdf',
      'Ticket 2 - General admission.pdf',
    ])
  })

  it('numbers a paid Order’s tickets as My tickets does, also once a Ticket Type is renamed', async () => {
    const org = await orgWithPaidTicketType()
    const buyer = await signedInPerson('Ada')
    const { checkoutId } = await buy(buyer, org, {
      tickets: [
        { ticketTypeId: org.paidTicketTypeId, quantity: 4 },
        { ticketTypeId: org.ticketTypeId, quantity: 4 },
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
        ticketType: { ...vip, name: 'Zone A' },
      },
      { context: org.owner },
    )
    const { tickets } = await call(event.getTickets, { code: org.code }, { context: buyer })
    expect(registered.tickets.map(({ id }) => id)).toEqual(tickets.map(({ id }) => id))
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
      { name: 'Lin', email: 'lin@example.com' },
    ]
    if (attending) attendees.push({ name: 'Ada', email: await emailOf(buyer) })
    const checkout = await buy({ ...buyer, mailer }, org, {
      tickets: [{ ticketTypeId: org.paidTicketTypeId, quantity: attendees.length, attendees }],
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
    expect(sentTo(mailer, 'lin@example.com')[0]?.text).toContain('this one stops working')
    expect(labelsIn(sentTo(mailer, 'lin@example.com')[0])).toEqual([
      expect.stringMatching(/VIP, Lin$/),
    ])
    expect(mailer.sent).toHaveLength(3)
  })

  it('withholds the confirmation and unnamed codes from a stale Buyer address after commit', async () => {
    const org = await orgWithPaidTicketType()
    const buyer = await signedInPerson('Ada')
    const { checkoutId } = await buy(buyer, org, {
      tickets: [{ ticketTypeId: org.paidTicketTypeId, quantity: 2 }],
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

    await sendOrderEmails({ ...buyer, db, mailer }, 'Registration email', registered)

    expect(mailer.sent).toHaveLength(0)
  })

  it('excludes the stored Attendee address when it no longer belongs to the claimant', async () => {
    const org = await orgWithPaidTicketType({ namedTickets: true })
    const buyer = await signedInPerson('Ada')
    const grace = newSignUp('Grace')
    const attendees = [{ name: grace.name, email: grace.email }]
    const checkout = await buy(buyer, org, {
      tickets: [{ ticketTypeId: org.paidTicketTypeId, quantity: 1, attendees }],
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

  const original = { name: 'Grace', email: 'grace@example.com' }
  const other = { name: 'Lin', email: 'lin@example.com' }
  it.each([
    { change: 'cancellation', replacements: [] },
    { change: 'reassignment', replacements: [other] },
    { change: 'reassignment back to the original address', replacements: [other, original] },
  ])('skips an obsolete invitation after $change during confirmation', async ({ replacements }) => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const buyer = await signedInPerson('Ada')
    const buyerEmail = await emailOf(buyer)
    const tickets = [{ ticketTypeId: org.ticketTypeId, quantity: 1, attendees: [original] }]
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

    await call(event.register, { code: org.code, tickets }, { context: { ...buyer, mailer } })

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
        { name: 'Grace', email: 'grace@example.com' },
      ]
      await call(
        event.register,
        { code: org.code, tickets: [{ ticketTypeId: org.ticketTypeId, quantity: 2, attendees }] },
        { context: buyer },
      )
      return 2
    },
    'unnamed tickets for an online Event': async (mailer: InMemoryMailer) => {
      const org = await orgWithPublishedEvent({
        location: { kind: 'online', url: 'https://meet.example.com/summit' },
      })
      const buyer = { ...(await signedInPerson('Ada')), mailer }
      const tickets = [{ ticketTypeId: org.ticketTypeId, quantity: 2 }]
      await call(event.register, { code: org.code, tickets }, { context: buyer })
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
      { name: 'Grace', email: 'grace@example.com' },
    ]
    const checkout = await buy(buyer, org, {
      tickets: [{ ticketTypeId: org.paidTicketTypeId, quantity: 2, attendees }],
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
    expect(sentTo(mailer, 'grace@example.com').map(labelsIn)).toEqual([
      [expect.stringMatching(/VIP, Grace$/)],
    ])
    expect(log).toHaveBeenCalledOnce()
    expect(log.mock.calls.flat().map(String).join(' ')).not.toContain('sensitive provider response')
  })

  it("keeps the Order and logs the guest's seat, never its code, when their email fails", async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const mailer = new InMemoryMailer()
    const buyer = { ...(await signedInPerson('Ada')), mailer }
    const attendees = [{ name: 'Grace', email: 'grace@example.com' }]
    mailer.failFor('grace@example.com')
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    await call(
      event.register,
      { code: org.code, tickets: [{ ticketTypeId: org.ticketTypeId, quantity: 1, attendees }] },
      { context: buyer },
    )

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
