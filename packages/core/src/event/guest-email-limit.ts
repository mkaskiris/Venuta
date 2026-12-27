import type { Db } from '@venuta/db'
import { countRecentSends } from '../identity/index.ts'
import type { AttendeeIssue, OrderTickets } from './order-input.ts'

/** Anyone can type a stranger's address on a ticket, so one address gets only a few emails an hour. */
const limit = { max: 5, windowMs: 60 * 60 * 1000 }

const identifierOf = (email: string) => `guest-ticket-email:${email.toLowerCase()}`

/** The verification value Better Auth stores for a sent email, so it counts toward the limit. */
export function guestEmailSend(email: string) {
  return {
    identifier: identifierOf(email),
    value: email.toLowerCase(),
    expiresAt: new Date(Date.now() + limit.windowMs),
  }
}

/** The first ticket whose guest can't be emailed for now. The Buyer's own address has no limit. */
export async function guestEmailIssue(
  db: Pick<Db, 'select'>,
  tickets: Pick<OrderTickets[number], 'attendees'>[],
  buyerEmail: string,
): Promise<AttendeeIssue | undefined> {
  const emails = tickets.flatMap(({ attendees = [] }) => attendees.map(({ email }) => email))
  const sends = await countRecentSends(db, emails.map(identifierOf))
  const index = emails.findIndex(
    (email) =>
      email !== buyerEmail.toLowerCase() && (sends.get(identifierOf(email)) ?? 0) >= limit.max,
  )
  return index < 0 ? undefined : { ok: false, reason: 'GUEST_EMAIL_LIMIT', ticket: index + 1 }
}
