import {
  changedTicketEmail,
  claimTickets,
  type FailedRecipient,
  loggableFailure,
  type Mailer,
  type OrderTicket,
  openQuestionsOf,
  orderEmailCodes,
  type RegisteredEvent,
  type TicketChange,
} from '@venuta/core'
import type { Db } from '@venuta/db'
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
 * Confirms an Order that became active to its Buyer, and tells each named guest about their
 * ticket. Each seat's code goes only to its holder: a guest's to that guest, the Buyer's own
 * and unnamed ones to the Buyer.
 */
export async function sendOrderEmails(
  { db, mailer, baseUrl }: { db: Db; mailer: Mailer; baseUrl: string },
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
  await sendAfterCommit(what, buyer.id, async (emails) => {
    const codes = await orderEmailCodes(db, event, buyer, tickets, null)
    if (!codes) return
    await mailer.send(
      await emails.registrationEmail({
        to: buyer.email,
        event,
        tickets,
        codes,
        paid: !!payment,
        invoicedRegistrationId: payment?.invoicedRegistrationId ?? null,
        baseUrl,
      }),
    )
  })
  for (const [index, ticket] of tickets.entries()) {
    const email = ticket.attendeeEmail
    if (ticket.own || !email || email === buyer.email.toLowerCase()) continue
    await sendAfterCommit(what, ticket.id, async (emails) => {
      const codes = await orderEmailCodes(db, event, buyer, [ticket], email)
      const token = codes?.get(ticket.id)
      if (token === undefined) return
      await mailer.send(
        await emails.namedTicketEmail({
          to: email,
          event,
          buyer: buyer.name,
          questions: await openQuestionsOf(db, {
            organizationId: event.organizationId,
            eventId: event.id,
            id: ticket.id,
          }),
          baseUrl,
          ticket: { ...ticket, number: index + 1, token },
        }),
      )
    })
  }
}

/** Links the tickets waiting for the Person's verified email to them, and emails each new code. */
export async function claimWaitingTickets(
  context: { db: Db; mailer: Mailer; baseUrl: string },
  person: { id: string; email: string; emailVerified: boolean },
) {
  if (!person.emailVerified) return
  const changes = await claimTickets(context.db, person.id, person.email)
  for (const change of changes) await sendChangedTicket(context, change)
}

export async function sendChangedTicket(
  { db, mailer, baseUrl }: { db: Db; mailer: Mailer; baseUrl: string },
  change: TicketChange,
) {
  await sendAfterCommit('Ticket replacement email', change.id, async (emails) => {
    const delivery = await changedTicketEmail(db, change)
    if (delivery) await mailer.send(await emails.namedTicketEmail({ ...delivery, baseUrl }))
  })
}
