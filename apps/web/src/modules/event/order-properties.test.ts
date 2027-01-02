import { isDeepStrictEqual } from 'node:util'
import { call, ORPCError } from '@orpc/server'
import { InMemoryMailer } from '@venuta/core/testing'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import * as fc from 'fast-check'
import { expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { onOwnConnection, signedInPerson } from '#/testing/auth'
import {
  addSession,
  alwaysOnSale,
  orgWithPaidTicketType,
  placeOrder,
  showAgenda,
  vip,
  wholeEvent,
} from '#/testing/event'
import {
  checkoutCompleted,
  checkoutExpired,
  deliverStripeWebhook,
  refundChanged,
} from '#/testing/payments'
import { event } from './event.router'

// Random steps on one Event, each checked against `outcomeOf`, a small model of the rules. What
// Venuta answers and stores must be what the model says, after every step. Two actions at once must
// end as if one came after the other. A failure prints its `seed` and `path`, for `fc.assert` to
// repeat its steps; the timing of a race can still differ.

/** The Sessions and their places. Pricing and Interviews run at the same time. */
const places = { Talk: 4, Pricing: 2, Interviews: 2 }
type Title = keyof typeof places
const titles = ['Interviews', 'Pricing', 'Talk'] as const satisfies Title[]

/** The prices an organizer switches between, with the VAT in each at 21%. */
const vatIn = { 12100: 2100, 1000: 174 }
type Price = keyof typeof vatIn

type Ticket = { status: string; version: number; sessions: string[] }
type Sale = {
  buyer: number
  status: string
  totalCents: number
  ticket: { priceCents: number; vatRateBp: number; vatAmountCents: number }
  tickets: Ticket[]
  payments: { status: string; amountCents: number; accountId: string }[]
  /** Succeeded refunds in cents, by Stripe's id. */
  refunds: Record<string, number>
}
type State = {
  type: { version: number; capacity: number | null; priceCents: number; sold: number }
  orders: Record<string, Sale>
}

type Action =
  /** `orderId` is the Order it made, once it has. */
  | { kind: 'buy'; buyer: number; quantity: number; repeat: boolean; orderId: string }
  | { kind: 'pay'; orderId: string }
  | { kind: 'expire'; orderId: string }
  | { kind: 'refund'; orderId: string; refundId: string; amountCents: number }
  | { kind: 'cancel'; orderId: string; ticket: number }
  | { kind: 'choose'; orderId: string; ticket: number; version: number; sessions: Title[] }
  | { kind: 'edit'; version: number; capacity: number; priceCents: Price }

const live = (state: State) =>
  Object.values(state.orders).flatMap(({ tickets }) =>
    tickets.filter(({ status }) => status !== 'cancelled'),
  )

const isFull = (state: State, title: Title) =>
  live(state).filter(({ sessions }) => sessions.includes(title)).length >= places[title]

/** Applies `action` to `state`, and returns what its caller is told. */
function outcomeOf(state: State, action: Action, accountId: string): string {
  if (action.kind === 'edit') {
    if (action.version !== state.type.version) return 'TICKET_TYPE_CONFLICT'
    if (action.capacity < state.type.sold) return 'CAPACITY_BELOW_REGISTERED'
    const { capacity, priceCents } = action
    Object.assign(state.type, { capacity, priceCents, version: action.version + 1 })
    return 'ok'
  }
  if (action.kind === 'buy') {
    const { buyer, quantity } = action
    if (quantity < 1 || quantity > 10) return 'BAD_REQUEST'
    const own = Object.values(state.orders).filter((order) => order.buyer === buyer)
    if (own.some(({ status }) => status === 'pending')) return 'ALREADY_REGISTERED'
    const hasTicket = own.some(({ tickets }) => tickets.some(({ status }) => status === 'active'))
    if (action.repeat !== hasTicket) return hasTicket ? 'ALREADY_REGISTERED' : 'EVENT_CONFLICT'
    const { capacity, sold, priceCents } = state.type
    if (capacity !== null && sold + quantity > capacity) return 'SOLD_OUT'
    const tickets: Ticket[] = []
    state.orders[action.orderId] = {
      buyer,
      status: 'pending',
      totalCents: priceCents * quantity,
      ticket: { priceCents, vatRateBp: 2100, vatAmountCents: vatIn[priceCents as Price] },
      tickets,
      payments: [{ status: 'pending', amountCents: priceCents * quantity, accountId }],
      refunds: {},
    }
    for (let i = 0; i < quantity; i++) {
      const free = titles.filter((title) => !isFull(state, title))
      // Of two at the same time, a new ticket gets neither.
      const clash = free.includes('Pricing') && free.includes('Interviews')
      tickets.push({ status: 'pending', version: 0, sessions: clash ? free.slice(2) : free })
    }
    state.type.sold += quantity
    return 'ok'
  }
  const order = state.orders[action.orderId]
  const [payment] = order?.payments ?? []
  if (!order || !payment) throw new Error(`No Order ${action.orderId}`)
  if (action.kind === 'refund') {
    order.refunds[action.refundId] = action.amountCents
    return 'ok'
  }
  if (action.kind === 'pay' || action.kind === 'expire') {
    if (order.status !== 'pending') return 'ok'
    const paid = action.kind === 'pay'
    order.status = paid ? 'completed' : 'cancelled'
    payment.status = paid ? 'succeeded' : 'expired'
    for (const ticket of order.tickets) ticket.status = paid ? 'active' : 'cancelled'
    if (!paid) state.type.sold -= order.tickets.length
    return 'ok'
  }
  const ticket = order.tickets[action.ticket]
  if (ticket?.status !== 'active') return 'REGISTRATION_NOT_ACTIVE'
  if (action.kind === 'cancel') {
    ticket.status = 'cancelled'
    state.type.sold -= 1
    return 'ok'
  }
  if (action.version !== ticket.version) return 'REGISTRATION_CONFLICT'
  const taken = action.sessions.filter((title) => !ticket.sessions.includes(title))
  if (taken.some((title) => isFull(state, title))) return 'SESSION_FULL'
  if (taken.length || action.sessions.length !== ticket.sessions.length) ticket.version += 1
  ticket.sessions = action.sessions
  return 'ok'
}

async function arrange(buyers: ORPCContext[]) {
  const org = await orgWithPaidTicketType({ capacity: 12 })
  const sessionIds = new Map<Title, string>()
  for (const title of titles) {
    const hour = title === 'Talk' ? 10 : 12
    const session = { places: places[title], startsAt: `${hour}:00`, endsAt: `${hour + 1}:00` }
    sessionIds.set(title, (await addSession(org, title, session)).id)
  }
  await showAgenda(org)
  const { accountId, payments } = org
  const people = await Promise.all(
    buyers.map(async (context) => {
      const session = await context.getAuth().api.getSession({ headers: context.headers })
      return session?.user.id
    }),
  )

  /** Everything stored for the Event, in the model's shape, and each Order's ticket ids. */
  async function read() {
    const db = org.owner.getDb()
    const { order, registration, payment, refund, sessionPlace, agendaSession, ticketType } = schema
    const [orders, tickets, paid, refunds, chosen, [type]] = await Promise.all([
      db.select().from(order).where(eq(order.organizationId, org.orgId)),
      db.select().from(registration).where(eq(registration.organizationId, org.orgId)),
      db.select().from(payment).where(eq(payment.organizationId, org.orgId)),
      db.select().from(refund).where(eq(refund.organizationId, org.orgId)),
      db
        .select({ ticketId: sessionPlace.registrationId, title: agendaSession.title })
        .from(sessionPlace)
        .innerJoin(agendaSession, eq(agendaSession.id, sessionPlace.sessionId))
        .where(eq(sessionPlace.organizationId, org.orgId)),
      db.select().from(ticketType).where(eq(ticketType.id, org.paidTicketTypeId)),
    ])
    if (!type) throw new Error('No Ticket Type')
    const ticketIds: Record<string, string[]> = {}
    const state: State = {
      type: {
        version: type.version,
        capacity: type.capacity,
        priceCents: type.priceCents,
        sold: type.registeredCount,
      },
      orders: {},
    }
    for (const { id, personId, status, totalCents } of orders) {
      const own = tickets
        .filter(({ orderId }) => orderId === id)
        .sort((a, b) => (a.id < b.id ? -1 : 1))
      const [first] = own
      if (!first) throw new Error(`Order ${id} has no tickets`)
      const sold = ({ priceCents, vatRateBp, vatAmountCents }: typeof first) => ({
        priceCents,
        vatRateBp,
        vatAmountCents,
      })
      expect(new Set(own.map((ticket) => JSON.stringify(sold(ticket)))).size).toBe(1)
      const ownPayments = paid.filter(({ orderId }) => orderId === id)
      ticketIds[id] = own.map((ticket) => ticket.id)
      state.orders[id] = {
        buyer: people.indexOf(personId),
        status,
        totalCents,
        ticket: sold(first),
        tickets: own.map((ticket) => ({
          status: ticket.status,
          version: ticket.version,
          sessions: chosen
            .filter(({ ticketId }) => ticketId === ticket.id)
            .map(({ title }) => title)
            .sort(),
        })),
        payments: ownPayments.map(({ status, amountCents, providerAccountId }) => ({
          status,
          amountCents,
          accountId: providerAccountId,
        })),
        refunds: Object.fromEntries(
          refunds
            .filter(({ status }) => status === 'succeeded')
            .filter(({ paymentId }) => ownPayments.some((payment) => payment.id === paymentId))
            .map(({ providerRefundId, amountCents }) => [providerRefundId, amountCents]),
        ),
      }
    }
    return { state, ticketIds }
  }

  const checkoutOf = (orderId: string) => {
    const checkout = payments.checkouts.find((checkout) => checkout.orderId === orderId)
    if (!checkout) throw new Error(`No Checkout for Order ${orderId}`)
    return checkout
  }

  /** Does `action`, on a connection of its own when it races another. */
  async function perform(action: Action, ticketIds: Record<string, string[]>, races: boolean) {
    const on = (context: ORPCContext) => ({
      ...(races ? onOwnConnection(context) : context),
      payments,
    })
    const owner = on(org.owner)
    const deliver = async (payload: string) => {
      const services = { payments, db: owner.getDb() }
      const response = await deliverStripeWebhook(payload, new InMemoryMailer(), services)
      expect(response.status).toBe(200)
    }
    const ofOrg = { orgSlug: org.slug, code: org.code }
    const ticketOf = ({ orderId, ticket }: { orderId: string; ticket: number }) =>
      ticketIds[orderId]?.[ticket] ?? ''
    switch (action.kind) {
      case 'buy': {
        const buyer = buyers[action.buyer]
        if (!buyer) throw new Error(`No Buyer ${action.buyer}`)
        const { checkoutUrl } = await placeOrder(on(buyer), {
          code: org.code,
          repeat: action.repeat,
          tickets: [
            {
              ticketTypeId: org.paidTicketTypeId,
              admits: wholeEvent,
              quantity: action.quantity,
            },
          ],
        })
        const checkout = payments.checkouts.find(({ url }) => url === checkoutUrl)
        if (!checkout) throw new Error('No Checkout')
        action.orderId = checkout.orderId
        return
      }
      case 'pay':
        return deliver(checkoutCompleted(accountId, checkoutOf(action.orderId).checkoutId))
      case 'expire':
        return deliver(checkoutExpired(accountId, checkoutOf(action.orderId).checkoutId))
      case 'refund':
        return deliver(refundChanged(accountId, action.refundId))
      case 'cancel':
        return call(
          event.cancelAttendeeRegistration,
          { ...ofOrg, registrationId: ticketOf(action) },
          { context: owner },
        )
      case 'choose': {
        const chosen = action.sessions.map((title) => sessionIds.get(title) ?? '')
        const { version } = action
        return call(
          event.changeAttendeeSessions,
          { ...ofOrg, registrationId: ticketOf(action), version, sessionIds: chosen },
          { context: owner },
        )
      }
      case 'edit': {
        const { version, capacity, priceCents } = action
        const ticketType = { ...vip, ...alwaysOnSale, capacity, priceCents }
        return call(
          event.updateTicketType,
          { ...ofOrg, ticketTypeId: org.paidTicketTypeId, version, ticketType },
          { context: owner },
        )
      }
    }
  }

  /** What `perform` answers: `ok`, or the code it is refused with. Anything else is a bug. */
  async function answer(...args: Parameters<typeof perform>) {
    try {
      await perform(...args)
      return 'ok'
    } catch (error) {
      if (error instanceof ORPCError) return String(error.code)
      throw error
    }
  }

  /** What Stripe refunded of each Order, in cents. */
  const refunded = new Map<string, number>()
  return { accountId, payments, checkoutOf, refunded, read, answer }
}

const index = fc.nat({ max: 9 })
const stale = fc.boolean()
const again = fc.boolean()
/**
 * What someone is about to do. `order` picks from the unpaid Orders, or the paid ones for a refund;
 * `again` repeats one already done. `ticket` picks from the active tickets. `rest` buys every ticket
 * left. `swap` gives up a ticket's Sessions for another, a full one if it can.
 */
const wish = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant('buy'),
      buyer: fc.nat({ max: 2 }),
      quantity: fc.oneof(
        { weight: 4, arbitrary: fc.integer({ min: 1, max: 5 }) },
        fc.integer({ min: 0, max: 11 }),
        fc.constant('rest'),
      ),
    }),
  },
  { weight: 4, arbitrary: fc.record({ kind: fc.constant('pay'), order: index, again }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('expire'), order: index, again }) },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant('refund'),
      order: index,
      amountCents: fc.integer({ min: 1, max: 30_000 }),
      again,
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({ kind: fc.constant('cancel'), ticket: index }),
  },
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant('choose'),
      ticket: index,
      sessions: fc.subarray([...titles]),
      stale,
    }),
  },
  { weight: 4, arbitrary: fc.record({ kind: fc.constant('swap'), ticket: index }) },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant('edit'),
      capacity: fc.integer({ min: 1, max: 14 }),
      priceCents: fc.constantFrom<Price[]>(12100, 1000),
      stale,
    }),
  },
)
type Wish = typeof wish extends fc.Arbitrary<infer T> ? T : never

const rest = (buyer: number) => ({ kind: 'buy', buyer: buyer % 3, quantity: 'rest' }) as const
/** Two Buyers who both want the last tickets. */
const lastTickets = fc.nat({ max: 2 }).map((buyer) => [rest(buyer), rest(buyer + 1)] as const)

/** One action, two different ones at once, or the same one twice at once. */
const step = fc.oneof(
  { weight: 3, arbitrary: fc.tuple(wish) },
  fc.tuple(wish, wish),
  lastTickets,
  wish.map((same) => [same, same] as const),
)

/** `wish` as the page that `state` shows would send it, or undefined when it can't be done. */
function actionFor(
  wish: Wish,
  { payments, accountId, checkoutOf, refunded }: Awaited<ReturnType<typeof arrange>>,
  state: State,
): Action | undefined {
  const seen = (version: number, stale: boolean) => Math.max(0, version - (stale ? 1 : 0))
  if (wish.kind === 'edit') {
    const { capacity, priceCents } = wish
    const version = seen(state.type.version, wish.stale)
    return { kind: 'edit', version, capacity, priceCents }
  }
  const orders = Object.entries(state.orders)
  if (wish.kind === 'buy') {
    const { buyer } = wish
    const left = (state.type.capacity ?? 0) - state.type.sold
    const quantity = wish.quantity === 'rest' ? Math.max(1, Math.min(left, 10)) : wish.quantity
    const repeat = orders.some(
      ([, order]) =>
        order.buyer === buyer && order.tickets.some(({ status }) => status === 'active'),
    )
    return { kind: 'buy', buyer, quantity, repeat, orderId: '' }
  }
  if (wish.kind === 'cancel' || wish.kind === 'choose' || wish.kind === 'swap') {
    const all = orders.flatMap(([orderId, { tickets }]) =>
      tickets.map((ticket, i) => ({ ...ticket, orderId, ticket: i })),
    )
    const active = all.filter(({ status }) => status === 'active')
    if (wish.kind === 'swap') {
      const swaps = active
        .filter(({ sessions }) => sessions.length)
        .flatMap(({ orderId, ticket, version, sessions }) =>
          titles
            .filter((title) => !sessions.includes(title))
            .map((title) => ({ orderId, ticket, version, sessions: [title] })),
        )
      const refused = swaps.filter(({ sessions: [title] }) => title && isFull(state, title))
      const among = refused.length ? refused : swaps
      const picked = among[wish.ticket % among.length]
      return picked && { kind: 'choose', ...picked }
    }
    const among = active.length ? active : all
    const picked = among[wish.ticket % among.length]
    if (!picked) return undefined
    const { orderId, ticket } = picked
    if (wish.kind === 'cancel') return { kind: 'cancel', orderId, ticket }
    const version = seen(picked.version, wish.stale)
    return { kind: 'choose', orderId, ticket, version, sessions: [...wish.sessions].sort() }
  }
  const refunds = wish.kind === 'refund'
  const open = orders.filter(([, { status }]) => status === (refunds ? 'completed' : 'pending'))
  const done = orders.filter(([, order]) =>
    refunds ? Object.keys(order.refunds).length : order.status !== 'pending',
  )
  const among = wish.again && done.length ? done : open
  const [orderId, order] = among[wish.order % among.length] ?? []
  if (!orderId || !order) return undefined
  const checkout = checkoutOf(orderId)
  switch (wish.kind) {
    case 'pay':
      // Stripe takes no payment on an expired Checkout, and doesn't expire a paid one.
      if (checkout.status === 'expired') return undefined
      if (checkout.status === 'open') payments.pay(accountId, checkout.checkoutId)
      return { kind: 'pay', orderId }
    case 'expire':
      if (checkout.status === 'paid') return undefined
      checkout.status = 'expired'
      return { kind: 'expire', orderId }
    case 'refund': {
      const [repeated] = wish.again ? Object.entries(order.refunds) : []
      if (repeated) {
        return { kind: 'refund', orderId, refundId: repeated[0], amountCents: repeated[1] }
      }
      // Stripe refunds no more than was paid, also when two refunds are made at once.
      const left = order.totalCents - (refunded.get(orderId) ?? 0)
      const amountCents = Math.min(wish.amountCents, left)
      if (amountCents === 0) return undefined
      const refundId = payments.refund(accountId, `pi_${checkout.checkoutId}`, amountCents)
      payments.updateRefund(refundId, { status: 'succeeded' })
      refunded.set(orderId, order.totalCents - left + amountCents)
      return { kind: 'refund', orderId, refundId, amountCents }
    }
  }
}

it('sells, pays, refunds, cancels and gives Session places by the rules, in any order and at once', async () => {
  const buyers = await Promise.all(['Ada', 'Bob', 'Eve'].map((name) => signedInPerson(name)))
  // Shrinking a failure can outlast the test's timeout, which would hide it: no run starts after this.
  const stopAt = Date.now() + 45_000
  await fc.assert(
    fc.asyncProperty(
      fc.noBias(fc.array(step, { minLength: 1, maxLength: 30, size: 'max' })),
      async (steps) => {
        if (Date.now() > stopAt) return
        const arranged = await arrange(buyers)
        let before = await arranged.read()
        for (const wishes of steps) {
          const [first, second] = wishes
          const one = actionFor(first, arranged, before.state)
          // The same one twice is one request or delivery that is repeated.
          const other =
            second &&
            (second === first ? one && { ...one } : actionFor(second, arranged, before.state))
          const actions = [one, other].filter((action) => action !== undefined)
          const answers = await Promise.all(
            actions.map((action, i) => arranged.answer(action, before.ticketIds, i > 0)),
          )
          const after = await arranged.read()
          const asIfInOrder = (order: number[]) => {
            const state = structuredClone(before.state)
            const told = [...answers]
            for (const i of order) {
              const action = actions[i]
              if (action) told[i] = outcomeOf(state, action, arranged.accountId)
            }
            return { answers: told, state }
          }
          const actual = { answers, state: after.state }
          const inOrder = asIfInOrder([0, 1])
          if (!isDeepStrictEqual(actual, asIfInOrder([1, 0]))) {
            expect(actual, JSON.stringify(actions)).toEqual(inOrder)
          }
          before = after
        }
      },
    ),
    { numRuns: 25 },
  )
}, 60_000)
