import type { Mailer, OrderTicket, Recipient, RegisteredEvent } from '@venuta/core'
import type * as registrationEmails from '#/modules/event/registration-email.server'

/**
 * Runs `deliver` after the write committed, so a failure is logged as `what`
 * rather than undoing the write. Failed recipients are logged by id, never address.
 */
export async function sendAfterCommit(
  what: string,
  deliver: (emails: typeof registrationEmails) => Promise<{ failed: Recipient[] } | undefined>,
): Promise<void> {
  try {
    // Loaded here so a Worker cold start for any other procedure skips React Email
    // (the chunk is ~318 KB, ~15 ms to evaluate in Node).
    const emails = await import('#/modules/event/registration-email.server')
    const failed = (await deliver(emails))?.failed ?? []
    if (failed.length) {
      console.error(
        `${what} failed for ${failed.length} recipients`,
        failed.map((recipient) => recipient.id),
      )
    }
  } catch (error) {
    console.error(`${what} failed`, error)
  }
}

export async function sendOrderEmails(
  { mailer, baseUrl }: { mailer: Mailer; baseUrl: string },
  what: string,
  {
    buyer,
    event,
    tickets,
    payment,
  }: {
    buyer: { name: string; email: string }
    event: RegisteredEvent
    tickets: OrderTicket[]
    payment?: { invoicedRegistrationId: string | null }
  },
) {
  await sendAfterCommit(what, async (emails) => {
    await mailer.send(
      await emails.registrationEmail({
        to: buyer.email,
        event,
        tickets,
        paid: !!payment,
        invoicedRegistrationId: payment?.invoicedRegistrationId ?? null,
        baseUrl,
      }),
    )
  })
  const guests = tickets.flatMap(({ id, own, attendeeEmail }) =>
    !own && attendeeEmail && attendeeEmail !== buyer.email.toLowerCase()
      ? [{ id, email: attendeeEmail }]
      : [],
  )
  if (guests.length) {
    await sendAfterCommit(what, async (emails) =>
      mailer.sendToEach(await emails.namedTicketEmail(event, buyer.name, baseUrl), guests),
    )
  }
}
