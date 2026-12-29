import type { Db } from '@venuta/db'
import { countSends, lockSends, recentSends, uncountSend } from '../identity/index.ts'
import type { AttendeeIssue, OrderTickets } from './order-input.ts'

/** Anyone can type a stranger's address on a ticket, so one address gets only a few emails an hour. */
const limit = { max: 5, windowMs: 60 * 60 * 1000 }

/** An email to the guest at `email`; `emailId` finds its count again. */
export type GuestEmail = { email: string; emailId: string }

const identifierOf = (email: string) => `guest-ticket-email:${email}`

const sendOf = ({ email, emailId }: GuestEmail) => ({ identifier: identifierOf(email), emailId })

/** The first of the guests' `emails`, one for each ticket, that can't be sent all of its own for now. */
export async function findGuestAtLimit(db: Pick<Db, 'select'>, emails: string[]) {
  if (!emails.length) return undefined
  const sends = await recentSends(db, emails.map(identifierOf))
  return emails.find((email) => {
    const more = emails.filter((other) => other === email).length
    return (sends.get(identifierOf(email)) ?? 0) + more > limit.max
  })
}

/**
 * Counts emails to `guests` in the transaction that will cause them, or none when one is at the
 * limit, whose address it returns. `uncountGuestEmail` takes back one that isn't sent.
 */
export async function takeGuestEmails(
  tx: Pick<Db, 'select' | 'insert' | 'execute'>,
  guests: GuestEmail[],
) {
  if (!guests.length) return undefined
  const emails = guests.map(({ email }) => email)
  await lockSends(tx, emails.map(identifierOf))
  const refused = await findGuestAtLimit(tx, emails)
  if (!refused) await countGuestEmails(tx, guests)
  return refused
}

export function countGuestEmails(db: Pick<Db, 'insert'>, guests: GuestEmail[]) {
  return countSends(db, guests.map(sendOf), limit.windowMs)
}

export function uncountGuestEmail(db: Pick<Db, 'delete'>, guest: GuestEmail) {
  return uncountSend(db, sendOf(guest))
}

export const emailsOn = (tickets: Pick<OrderTickets[number], 'attendees'>[]) =>
  tickets.flatMap(({ attendees = [] }) => attendees.map(({ email }) => email))

export function guestEmailIssue(
  tickets: Pick<OrderTickets[number], 'attendees'>[],
  refused: string,
): AttendeeIssue {
  return {
    ok: false,
    reason: 'GUEST_EMAIL_LIMIT',
    ticket: emailsOn(tickets).indexOf(refused) + 1,
  }
}
