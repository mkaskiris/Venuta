import {
  changedTicketEmail,
  claimTickets,
  countGuestEmails,
  type FailedRecipient,
  type GuestEmail,
  type ImageUrl,
  loggableFailure,
  type Mailer,
  needsPlaces,
  type OrderTicket,
  openQuestionsOf,
  orderEmailCodes,
  type RegisteredEvent,
  sessionsOfTickets,
  type TicketChange,
  uncountGuestEmail,
} from '@venuta/core'
import type { Db } from '@venuta/db'
import { withCoverUrl } from '#/modules/event/event-image-url'
import type * as registrationEmails from '#/modules/event/registration-email.server'

/**
 * Runs `deliver` after the write committed, so a failure is logged as `what`
 * rather than undoing the write. `recipientId` names the one recipient, or the ticket the email
 * is about; it is null when `deliver` emails many and returns those that failed.
 */
export async function sendAfterCommit(
  what: string,
  recipientId: string | null,
  deliver: (
    emails: typeof registrationEmails,
  ) => Promise<{ failed: FailedRecipient[] } | undefined>,
): Promise<void> {
  try {
    // Loaded here so a Worker cold start for any other procedure skips React Email
    // (the chunk is ~318 KB, ~15 ms to evaluate in Node).
    const emails = await import('#/modules/event/registration-email.server')
    const failed = (await deliver(emails))?.failed ?? []
    if (failed.length) {
      console.error(
        `${what} failed for ${failed.length} recipients`,
        failed.map(({ recipient, failure }) => ({ id: recipient.id, ...failure })),
      )
    }
  } catch (error) {
    const failure = loggableFailure(error)
    console.error(`${what} failed`, [recipientId ? { id: recipientId, ...failure } : failure])
  }
}

/**
 * Sends a guest's ticket email; `deliver` says whether it did. A free Order or a ticket change was
 * `counted` toward the address's limit when it was saved, a paid Order counts only what it sent.
 */
async function sendToGuest(
  db: Db,
  what: string,
  { ticketId, counted, ...guest }: GuestEmail & { ticketId: string; counted: boolean },
  deliver: (emails: typeof registrationEmails) => Promise<boolean>,
) {
  let sent = false
  await sendAfterCommit(what, ticketId, async (emails) => {
    sent = await deliver(emails)
  })
  if (sent === counted) return
  await sendAfterCommit(`${what} count`, ticketId, async () => {
    await (sent ? countGuestEmails(db, [guest]) : uncountGuestEmail(db, guest))
  })
}

type Delivery = { db: Db; mailer: Mailer; imageUrl: ImageUrl; baseUrl: string }

/**
 * Confirms an Order that became active to its Buyer, and tells each named guest about their
 * ticket. Each seat's code goes only to its holder: a guest's to that guest, the Buyer's own
 * and unnamed ones to the Buyer.
 */
export async function sendOrderEmails(
  context: Delivery,
  what: string,
  {
    buyer,
    event,
    tickets,
    payment,
  }: {
    buyer: { id: string; name: string; email: string }
    event: RegisteredEvent
    tickets: OrderTicket[]
    payment?: { invoicedRegistrationId: string | null }
  },
) {
  const { db, mailer, baseUrl } = context
  const guests = tickets.flatMap((ticket) => {
    const email = ticket.attendeeEmail
    if (ticket.own || !email || email === buyer.email.toLowerCase()) return []
    return [{ ticket, email }]
  })
  await sendAfterCommit(what, buyer.id, async (emails) => {
    const codes = await orderEmailCodes(db, event, buyer, tickets, null)
    if (!codes) return
    await mailer.send(
      await emails.registrationEmail({
        buyer,
        event: withCoverUrl(context, event, 'page'),
        tickets,
        emailed: new Set(guests.map(({ ticket }) => ticket.id)),
        codes,
        sessions: await sessionsOfTickets(
          db,
          tickets.map(({ id }) => id),
          buyer.id,
        ),
        paid: !!payment,
        invoicedRegistrationId: payment?.invoicedRegistrationId ?? null,
        baseUrl,
      }),
    )
  })
  for (const { ticket, email } of guests) {
    const guest = { ticketId: ticket.id, email, emailId: ticket.id, counted: !payment }
    await sendToGuest(db, what, guest, async (emails) => {
      const codes = await orderEmailCodes(db, event, buyer, [ticket], email)
      const seat = codes?.get(ticket.id)
      if (!seat) return false
      const sessions = await sessionsOfTickets(db, [ticket.id], buyer.id)
      await mailer.send(
        await emails.namedTicketEmail({
          to: email,
          event: withCoverUrl(context, event, 'page'),
          buyer: buyer.name,
          questions: await openQuestionsOf(db, {
            organizationId: event.organizationId,
            eventId: event.id,
            id: ticket.id,
          }),
          baseUrl,
          ticket: {
            ...ticket,
            ...seat,
            sessions: sessions.get(ticket.id) ?? [],
            needsPlaces: await needsPlaces(db, event, ticket.id),
          },
        }),
      )
      return true
    })
  }
}

/** Links the tickets waiting for the Person's verified email to them, and emails each new code. */
export async function claimWaitingTickets(
  context: Delivery,
  person: { id: string; email: string; emailVerified: boolean },
) {
  if (!person.emailVerified) return
  const changes = await claimTickets(context.db, person.id, person.email)
  await Promise.all(changes.map((change) => sendChangedTicket(context, change)))
}

export async function sendChangedTicket(context: Delivery, change: TicketChange) {
  const what = 'Ticket replacement email'
  const { db, mailer, baseUrl } = context
  async function deliver(emails: typeof registrationEmails) {
    const changed = await changedTicketEmail(db, change)
    if (!changed) return false
    const event = withCoverUrl(context, changed.event, 'page')
    await mailer.send(await emails.namedTicketEmail({ ...changed, event, baseUrl }))
    return true
  }
  if ('invitedBy' in change) {
    const guest = { ...change, ticketId: change.id, counted: true }
    return sendToGuest(db, what, guest, deliver)
  }
  await sendAfterCommit(what, change.id, async (emails) => {
    await deliver(emails)
  })
}
