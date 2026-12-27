import type { Db } from '@venuta/db'
import { countSends, lockRecentSends, uncountSend } from '../identity/index.ts'
import type { AttendeeIssue, OrderTickets } from './order-input.ts'

/** Anyone can type a stranger's address on a ticket, so one address gets only a few emails an hour. */
const limit = { max: 5, windowMs: 60 * 60 * 1000 }

const identifierOf = (email: string) => `guest-ticket-email:${email.toLowerCase()}`

type NamedTickets = Pick<OrderTickets[number], 'attendees'>[]

function emailsOf(tickets: NamedTickets, buyerEmail: string) {
  return tickets.flatMap(({ attendees = [] }) =>
    attendees.map(({ email }) => ({ email, isGuest: email !== buyerEmail.toLowerCase() })),
  )
}

/**
 * The first ticket whose guest can't be emailed for now. Others asking about the same guests wait
 * for its transaction to end, so `countGuestEmails` in it can't pass the limit.
 */
export async function guestEmailIssue(
  db: Pick<Db, 'select' | 'execute'>,
  tickets: NamedTickets,
  buyerEmail: string,
): Promise<AttendeeIssue | undefined> {
  const emails = emailsOf(tickets, buyerEmail)
  const guests = emails.filter(({ isGuest }) => isGuest)
  if (!guests.length) return undefined
  const sends = await lockRecentSends(
    db,
    guests.map(({ email }) => identifierOf(email)),
  )
  const index = emails.findIndex(
    ({ email, isGuest }) => isGuest && (sends.get(identifierOf(email)) ?? 0) >= limit.max,
  )
  return index < 0 ? undefined : { ok: false, reason: 'GUEST_EMAIL_LIMIT', ticket: index + 1 }
}

/** Counts emails about to be sent; `uncountGuestEmail` takes back one that wasn't. */
export function countGuestEmails(
  db: Pick<Db, 'insert'>,
  tickets: NamedTickets,
  buyerEmail: string,
) {
  const guests = emailsOf(tickets, buyerEmail).filter(({ isGuest }) => isGuest)
  return countSends(
    db,
    guests.map(({ email }) => sendTo(email)),
  )
}

export function countGuestEmail(db: Pick<Db, 'insert'>, email: string) {
  return countSends(db, [sendTo(email)])
}

export function uncountGuestEmail(db: Pick<Db, 'select' | 'delete'>, email: string) {
  return uncountSend(db, identifierOf(email))
}

function sendTo(email: string) {
  return {
    identifier: identifierOf(email),
    value: email.toLowerCase(),
    expiresAt: new Date(Date.now() + limit.windowMs),
  }
}
