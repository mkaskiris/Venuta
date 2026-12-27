import {
  changedTicketEmail,
  claimTickets,
  type FailedRecipient,
  type ImageUrl,
  loggableFailure,
  type Mailer,
  type OrderTicket,
  openQuestionsOf,
  orderEmailCodes,
  type RegisteredEvent,
  type TicketChange,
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

type Delivery = { db: Db; mailer: Mailer; imageUrl: ImageUrl; baseUrl: string }

/** Counts a guest's ticket email toward its address's limit. Call it only once the email is sent. */
export type RecordGuestEmail = (email: string) => Promise<void>

type GuestDelivery = Delivery & { recordGuestEmail: RecordGuestEmail }

/**
 * Confirms an Order that became active to its Buyer, and tells each named guest about their
 * ticket. Each seat's code goes only to its holder: a guest's to that guest, the Buyer's own
 * and unnamed ones to the Buyer.
 */
export async function sendOrderEmails(
  context: GuestDelivery,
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
  const { db, mailer, baseUrl, recordGuestEmail } = context
  const guests = tickets.flatMap((ticket, index) => {
    const email = ticket.attendeeEmail
    if (ticket.own || !email || email === buyer.email.toLowerCase()) return []
    return [{ ticket: { ...ticket, number: index + 1 }, email }]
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
        paid: !!payment,
        invoicedRegistrationId: payment?.invoicedRegistrationId ?? null,
        baseUrl,
      }),
    )
  })
  for (const { ticket, email } of guests) {
    await sendAfterCommit(what, ticket.id, async (emails) => {
      const codes = await orderEmailCodes(db, event, buyer, [ticket], email)
      const seat = codes?.get(ticket.id)
      if (!seat) return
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
          ticket: { ...ticket, ...seat },
        }),
      )
      await recordGuestEmail(email)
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
  for (const change of changes) await sendNewCode(context, change)
}

export async function sendChangedTicket(context: GuestDelivery, change: TicketChange) {
  await sendNewCode(context, change, 'invitedBy' in change ? context.recordGuestEmail : undefined)
}

async function sendNewCode(context: Delivery, change: TicketChange, record?: RecordGuestEmail) {
  await sendAfterCommit('Ticket replacement email', change.id, async (emails) => {
    const changed = await changedTicketEmail(context.db, change)
    if (!changed) return
    const event = withCoverUrl(context, changed.event, 'page')
    await context.mailer.send(
      await emails.namedTicketEmail({ ...changed, event, baseUrl: context.baseUrl }),
    )
    await record?.(change.email)
  })
}
