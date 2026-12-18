import { describe, expect, it } from 'vitest'
import { attendeeIssue, orderTickets, quantityLimit } from './order-input.ts'

describe('the quantity picker for a Ticket Type', () => {
  it.each([
    [null, 12, 10],
    [24, 2, 10],
    [5, 2, 3],
    [5, 5, 0],
  ] as const)('caps a capacity of %s with %i taken at %i', (capacity, registeredCount, limit) => {
    expect(quantityLimit({ capacity, registeredCount })).toBe(limit)
  })
})

describe('Attendees on a named Order', () => {
  const ada = { name: 'Ada', email: 'ada@example.com' }
  const bob = { name: 'Bob', email: 'bob@example.com' }
  const first = { ticketTypeId: 'general', quantity: 1, attendees: [ada] }

  it.each([
    ['a missing name', { email: ada.email }],
    ['a missing email', { name: ada.name }],
    ['a blank name', { ...ada, name: '   ' }],
    ['a malformed email', { ...ada, email: 'ada' }],
  ])('rejects %s', (_, attendee) => {
    expect(orderTickets.safeParse([{ ...first, attendees: [attendee] }]).success).toBe(false)
  })

  it.each([
    ['no attendees', undefined, [], 'ATTENDEE_REQUIRED', 2],
    ['one missing', [bob], [], 'ATTENDEE_REQUIRED', 3],
    ['one extra', [bob, ada, bob], [], 'ATTENDEE_REQUIRED', 4],
    [
      'another Ticket Type with the same email',
      [bob, { ...ada, email: ' ADA@example.com ' }],
      [],
      'ATTENDEE_DUPLICATE',
      3,
    ],
    ['a ticket already held', [bob, ada], [bob.email], 'ATTENDEE_DUPLICATE', 2],
  ] as const)('points to the ticket with %s', (_, attendees, taken, reason, ticket) => {
    const tickets = orderTickets.parse([first, { ticketTypeId: 'vip', quantity: 2, attendees }])
    expect(attendeeIssue(tickets, taken)).toEqual({ ok: false, reason, ticket })
  })

  it('trims names and lowercases addresses across Ticket Types', () => {
    const tickets = orderTickets.parse([
      first,
      {
        ticketTypeId: 'vip',
        quantity: 1,
        attendees: [{ name: ' Bob ', email: 'BOB@example.com ' }],
      },
    ])
    expect(attendeeIssue(tickets, [])).toBeUndefined()
    expect(tickets[1]?.attendees).toEqual([bob])
  })
})
