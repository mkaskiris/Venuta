import type { Db } from '@venuta/db'
import { countSends, lockSends, recentSends, uncountSend } from '../identity/index.ts'
import type { AttendeeIssue, OrderTickets } from './order-input.ts'

/** Anyone can type a stranger's address on a ticket, so one address gets only a few emails an hour. */
const limit = { max: 5, windowMs: 60 * 60 * 1000 }

const identifierOf = (guest: string) => `guest-ticket-email:${guest}`

/** The first of the addresses `guests` that can't be emailed for now. */
export async function findGuestAtLimit(db: Pick<Db, 'select'>, guests: string[]) {
  if (!guests.length) return undefined
  const sends = await recentSends(db, guests.map(identifierOf))
  return guests.find((guest) => (sends.get(identifierOf(guest)) ?? 0) >= limit.max)
}

/**
 * Counts an email to each of `guests` in the transaction that will cause it, or none when one of
 * them is at the limit, which it returns. `uncountGuestEmail` takes back one that isn't sent.
 */
export async function takeGuestEmails(
  tx: Pick<Db, 'select' | 'insert' | 'execute'>,
  guests: string[],
) {
  if (!guests.length) return undefined
  await lockSends(tx, guests.map(identifierOf))
  const refused = await findGuestAtLimit(tx, guests)
  if (!refused) await countGuestEmails(tx, guests)
  return refused
}

export function countGuestEmails(db: Pick<Db, 'insert'>, guests: string[]) {
  return countSends(db, guests.map(identifierOf), limit.windowMs)
}

export function uncountGuestEmail(db: Pick<Db, 'select' | 'delete'>, guest: string) {
  return uncountSend(db, identifierOf(guest))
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
