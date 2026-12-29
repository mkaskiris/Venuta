import { call } from '@orpc/server'
import { InMemoryMailer } from '@venuta/core/testing'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { emailOf, onOwnConnection, sentTo, signedInPerson } from '#/testing/auth'
import {
  addPromoCode,
  alwaysOnSale,
  buy,
  cancelEvent,
  cancelOwnTicket,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  register,
  updatePromoCode,
  versionOf,
} from '#/testing/event'
import { setTermsUrl } from '#/testing/organization'
import { checkoutCompleted, checkoutExpired, deliverStripeWebhook } from '#/testing/payments'
import { event } from './event.router'

type PaidOrg = Awaited<ReturnType<typeof orgWithPaidTicketType>>

const quarterOff = { kind: 'percentage', bp: 2500 } as const
const free = { kind: 'percentage', bp: 10_000 } as const

async function buyerOf(org: PaidOrg, name = 'Buyer') {
  return {
    ...(await signedInPerson(name)),
    payments: org.payments,
    mailer: new InMemoryMailer(),
  }
}

/** One ticket of each of the Event's two Ticket Types, or as many paid ones as `paid`. */
function mixed(org: PaidOrg, paid = 1) {
  return [
    { ticketTypeId: org.ticketTypeId, quantity: 1 },
    { ticketTypeId: org.paidTicketTypeId, quantity: paid },
  ]
}

const vips = (org: PaidOrg, quantity: number) => [{ ticketTypeId: org.paidTicketTypeId, quantity }]

function registrationsOf(org: PaidOrg) {
  return org.owner
    .getDb()
    .select()
    .from(schema.registration)
    .where(eq(schema.registration.eventId, org.id))
}

const liveOf = async (org: PaidOrg) =>
  (await registrationsOf(org)).filter(({ status }) => status !== 'cancelled')

/** Changes a code straight in the database, which also takes what organizers may not enter. */
function changeCode(
  org: PaidOrg,
  id: string,
  change: Partial<typeof schema.promoCode.$inferInsert>,
) {
  return org.owner.getDb().update(schema.promoCode).set(change).where(eq(schema.promoCode.id, id))
}

/** How each state a code can be in but Working is arranged, once it exists. */
const states = {
  off: { turnedOffAt: new Date('2026-01-01T00:00:00Z') },
  ended: { endsAt: new Date('2026-01-01T00:00:00Z') },
  // 09:00 in Athens, where the Event is.
  scheduled: { startsAt: new Date('2098-01-18T07:00:00Z') },
}

function view(context: ORPCContext, code: string, promoCode?: string) {
  return call(event.getPublished, { code, promoCode }, { context })
}

async function codesOf(org: PaidOrg) {
  const { items } = await call(
    event.promoCodes,
    { orgSlug: org.slug, code: org.code },
    { context: org.owner },
  )
  return items
}

const usedOf = async (org: PaidOrg) => (await codesOf(org)).map(({ usedCount }) => usedCount)

describe('an Order with a promo code', () => {
  // VIP is 121.00 with 21% VAT, which is 21/121 of any price.
  it.each([
    { discount: quarterOff, priceCents: 9075, vatAmountCents: 1575 },
    { discount: { kind: 'amount', cents: 2100 } as const, priceCents: 10000, vatAmountCents: 1736 },
  ])('charges the price after $discount off each ticket, and keeps it with the code', async ({
    discount,
    priceCents,
    vatAmountCents,
  }) => {
    const org = await orgWithPaidTicketType()
    const { id } = await addPromoCode(org.owner, org, { code: 'NEWSLETTER', discount })
    const buyer = await buyerOf(org)

    const checkout = await buy(buyer, org, { tickets: vips(org, 2), promoCode: 'newsletter' })

    const line = { name: 'Tech Summit: VIP', priceCents, vatRateBp: 2100 }
    expect(checkout.items).toEqual([line, line])
    const sold = { status: 'pending', priceCents, vatRateBp: 2100, vatAmountCents, promoCodeId: id }
    expect(await registrationsOf(org)).toMatchObject([sold, sold])
    const db = buyer.getDb()
    expect(
      await db.select().from(schema.order).where(eq(schema.order.eventId, org.id)),
    ).toMatchObject([{ totalCents: 2 * priceCents }])
    expect(
      await db.select().from(schema.payment).where(eq(schema.payment.organizationId, org.orgId)),
    ).toMatchObject([{ amountCents: 2 * priceCents }])
  })

  it('sells the Ticket Types the code does not cover at full price, without it', async () => {
    const org = await orgWithPaidTicketType()
    const other = await call(
      event.addTicketType,
      {
        orgSlug: org.slug,
        code: org.code,
        ticketType: {
          name: 'Dinner',
          priceCents: 5000,
          vatRateBp: 0,
          capacity: null,
          ...alwaysOnSale,
        },
      },
      { context: org.owner },
    )
    const { id } = await addPromoCode(org.owner, org, {
      code: 'SPEAKER',
      discount: free,
      ticketTypeIds: [org.paidTicketTypeId],
      maxTickets: 1,
    })
    const tickets = [...vips(org, 1), { ticketTypeId: other.id, quantity: 2 }]

    const checkout = await buy(await buyerOf(org), org, { tickets, promoCode: 'SPEAKER' })

    expect(checkout.items.map(({ priceCents }) => priceCents)).toEqual([5000, 5000])
    const sold = (await registrationsOf(org)).map(({ ticketTypeId, priceCents, promoCodeId }) => ({
      ticketTypeId,
      priceCents,
      promoCodeId,
    }))
    const dinner = { ticketTypeId: other.id, priceCents: 5000, promoCodeId: null }
    expect(sold).toHaveLength(3)
    expect(sold).toEqual(
      expect.arrayContaining([
        { ticketTypeId: org.paidTicketTypeId, priceCents: 0, promoCodeId: id },
        dinner,
      ]),
    )
    expect(sold.filter(({ promoCodeId }) => promoCodeId === null)).toEqual([dinner, dinner])
  })

  it('is refused with how many are left when it needs more places than the code has, counting an unpaid Checkout until it expires', async () => {
    const org = await orgWithPaidTicketType()
    await addPromoCode(org.owner, org, { code: 'EARLY', discount: quarterOff, maxTickets: 3 })
    const held = await buy(await buyerOf(org, 'First'), org, {
      tickets: vips(org, 2),
      promoCode: 'EARLY',
    })
    const late = await buyerOf(org, 'Late')
    const order = (quantity: number) =>
      buy(late, org, { tickets: vips(org, quantity), promoCode: 'EARLY' })

    await expect(order(2)).rejects.toMatchObject({
      code: 'PROMO_CODE_USED_UP',
      defined: true,
      message: 'Only 1 ticket is left on EARLY.',
    })
    expect(await registrationsOf(org)).toHaveLength(2)
    expect(org.payments.checkouts).toHaveLength(1)

    await deliverStripeWebhook(checkoutExpired(org.accountId, held.checkoutId), org.mailer)
    await order(3)
    expect(await usedOf(org)).toEqual([3])
  })

  it('sells the last place on a code once when two Buyers want it at the same time', async () => {
    const org = await orgWithPaidTicketType()
    await addPromoCode(org.owner, org, { code: 'EARLY', discount: free, maxTickets: 1 })
    const [ada, bob] = await Promise.all([signedInPerson('Ada'), signedInPerson('Bob')])

    const results = await Promise.allSettled(
      [ada, bob].map((person) =>
        register(onOwnConnection(person), org.code, org.paidTicketTypeId, { promoCode: 'EARLY' }),
      ),
    )

    expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(results.find(({ status }) => status === 'rejected')).toMatchObject({
      reason: { code: 'PROMO_CODE_USED_UP' },
    })
    expect(await usedOf(org)).toEqual([1])
  })

  it.each([
    ['off', 'PROMO_CODE_INVALID', "This code isn't valid."],
    ['ended', 'PROMO_CODE_ENDED', 'EARLY has ended. Tickets are at the normal price.'],
    ['scheduled', 'PROMO_CODE_NOT_STARTED', 'EARLY starts on 18 January 2098 at 09:00.'],
  ] as const)('is refused while the discount code is %s with %s, holding nothing', async (state, refusal, message) => {
    const org = await orgWithPaidTicketType()
    const { id } = await addPromoCode(org.owner, org, { code: 'EARLY', discount: quarterOff })
    await changeCode(org, id, states[state])

    await expect(buy(await buyerOf(org), org, { promoCode: 'EARLY' })).rejects.toMatchObject({
      code: refusal,
      defined: true,
      message,
    })
    expect(await registrationsOf(org)).toEqual([])
    expect(org.payments.checkouts).toEqual([])
  })

  it('is refused once the discount code is used up', async () => {
    const org = await orgWithPaidTicketType()
    await addPromoCode(org.owner, org, { code: 'EARLY', discount: quarterOff, maxTickets: 1 })
    await buy(await buyerOf(org, 'First'), org, { promoCode: 'EARLY' })

    await expect(
      buy(await buyerOf(org, 'Late'), org, { promoCode: 'EARLY' }),
    ).rejects.toMatchObject({
      code: 'PROMO_CODE_USED_UP',
      message: 'EARLY has been used up. Tickets are at the normal price.',
    })
    expect(await registrationsOf(org)).toHaveLength(1)
  })

  it.each([
    ['nobody has', 'NOBODYS'],
    ["another Org's Event has", 'THEIRS'],
    ['no code can be', 'not a code!'],
  ])('is refused with a code %s with PROMO_CODE_INVALID', async (_, promoCode) => {
    const org = await orgWithPaidTicketType()
    const other = await orgWithPublishedEvent()
    await addPromoCode(other.owner, other, { code: 'THEIRS', discount: free })

    await expect(buy(await buyerOf(org), org, { promoCode })).rejects.toMatchObject({
      code: 'PROMO_CODE_INVALID',
    })
    expect(await registrationsOf(org)).toEqual([])
  })

  it('says a Ticket Type is sold out before anything about the code', async () => {
    const org = await orgWithPaidTicketType({ capacity: 1 })

    await expect(
      buy(await buyerOf(org), org, { tickets: vips(org, 2), promoCode: 'NOBODYS' }),
    ).rejects.toMatchObject({ code: 'SOLD_OUT' })
  })
})

describe('an Order with a promo code without a discount', () => {
  it.each([
    ['working', {}, true],
    ['off', states.off, false],
    ['ended', states.ended, false],
    ['scheduled', states.scheduled, false],
    ['short of places', { maxTickets: 1 }, false],
  ])('goes through at full price while the code is %s, and carries it only when it works', async (_, change, carried) => {
    const org = await orgWithPaidTicketType()
    const { id } = await addPromoCode(org.owner, org, { code: 'MARIA' })
    if (Object.keys(change).length) await changeCode(org, id, change)

    const checkout = await buy(await buyerOf(org), org, {
      tickets: mixed(org),
      promoCode: 'MARIA',
    })

    expect(checkout.items.map(({ priceCents }) => priceCents)).toEqual([12100])
    expect((await registrationsOf(org)).map(({ promoCodeId }) => promoCodeId)).toEqual(
      carried ? [id, id] : [null, null],
    )
  })

  it('goes through without the code once it is used up', async () => {
    const org = await orgWithPaidTicketType()
    await addPromoCode(org.owner, org, { code: 'MARIA', maxTickets: 1 })
    await buy(await buyerOf(org, 'First'), org, { promoCode: 'MARIA' })

    const checkout = await buy(await buyerOf(org), org, { promoCode: 'MARIA' })

    expect(checkout.items.map(({ priceCents }) => priceCents)).toEqual([12100])
    const carried = (await registrationsOf(org)).filter(({ promoCodeId }) => promoCodeId)
    expect(carried).toHaveLength(1)
    expect(await usedOf(org)).toEqual([1])
  })
})

describe('starting the Checkout of an Order with a promo code again', () => {
  async function leftUnpaid(discount: typeof quarterOff | null = quarterOff) {
    const org = await orgWithPaidTicketType()
    const { id } = await addPromoCode(org.owner, org, {
      code: 'EARLY',
      discount,
      ticketTypeIds: [org.paidTicketTypeId],
      maxTickets: 2,
    })
    const buyer = await buyerOf(org)
    await buy(buyer, org, { tickets: mixed(org, 2), promoCode: 'EARLY' })
    const startAgain = () => call(event.startCheckoutAgain, { code: org.code }, { context: buyer })
    return { org, id, buyer, startAgain }
  }

  it.each([
    ['used up', {}],
    ['ended', states.ended],
    ['turned off', states.off],
    ['limited to fewer tickets', { maxTickets: 1 }],
  ])('keeps the code once it is %s, on the tickets that had it', async (_, change) => {
    const { org, id, startAgain } = await leftUnpaid()
    if (Object.keys(change).length) await changeCode(org, id, change)

    await startAgain()

    expect(org.payments.checkouts.at(-1)?.items.map(({ priceCents }) => priceCents)).toEqual([
      9075, 9075,
    ])
    const live = await liveOf(org)
    expect(live).toHaveLength(3)
    for (const { ticketTypeId, promoCodeId } of live) {
      expect(promoCodeId).toBe(ticketTypeId === org.paidTicketTypeId ? id : null)
    }
    expect(await usedOf(org)).toEqual([2])
  })

  /** Stripe reports the old Checkout expired before the restart takes its places back, then `meanwhile` runs. */
  function expiresEarly(org: PaidOrg, meanwhile: () => Promise<unknown>) {
    const expire = org.payments.expireCheckout.bind(org.payments)
    vi.spyOn(org.payments, 'expireCheckout').mockImplementationOnce(async (accountId, id) => {
      const answer = await expire(accountId, id)
      await deliverStripeWebhook(checkoutExpired(accountId, id), new InMemoryMailer())
      await meanwhile()
      return answer
    })
  }

  it('keeps the code when its places were freed early and nobody took them', async () => {
    const { org, id, startAgain } = await leftUnpaid()
    expiresEarly(org, () => changeCode(org, id, states.ended))

    await startAgain()

    expect(org.payments.checkouts.at(-1)?.items.map(({ priceCents }) => priceCents)).toEqual([
      9075, 9075,
    ])
    expect(await usedOf(org)).toEqual([2])
  })

  it('is refused when another Buyer took a place freed early', async () => {
    const { org, startAgain } = await leftUnpaid()
    const other = await buyerOf(org, 'Other')
    expiresEarly(org, () => buy(other, org, { promoCode: 'EARLY' }))

    await expect(startAgain()).rejects.toMatchObject({
      code: 'PROMO_CODE_USED_UP',
      message: 'Only 1 ticket is left on EARLY.',
    })

    expect(await usedOf(org)).toEqual([1])
    expect(await liveOf(org)).toHaveLength(1)
  })

  it('goes on without a code that gives no discount when another Buyer took a place freed early', async () => {
    const { org, startAgain } = await leftUnpaid(null)
    const other = await buyerOf(org, 'Other')
    expiresEarly(org, () => buy(other, org, { promoCode: 'EARLY' }))

    await startAgain()

    expect(await liveOf(org)).toHaveLength(4)
    expect(await usedOf(org)).toEqual([1])
  })

  it("uses the code's discount and the Ticket Type's price of that moment", async () => {
    const { org, id, startAgain } = await leftUnpaid()
    await changeCode(org, id, { discountBp: 5000 })
    await org.owner
      .getDb()
      .update(schema.ticketType)
      .set({ priceCents: 20_000 })
      .where(eq(schema.ticketType.id, org.paidTicketTypeId))

    await startAgain()

    expect(org.payments.checkouts.at(-1)?.items.map(({ priceCents }) => priceCents)).toEqual([
      10_000, 10_000,
    ])
  })

  it('completes at once when the code makes every ticket free by then', async () => {
    const { org, id, buyer, startAgain } = await leftUnpaid()
    await changeCode(org, id, { discountBp: 10_000 })

    await expect(startAgain()).resolves.toEqual({ checkoutUrl: null })

    expect(org.payments.checkouts).toMatchObject([{ status: 'expired' }])
    expect((await liveOf(org)).map(({ status }) => status)).toEqual(['active', 'active', 'active'])
    expect(sentTo(buyer.mailer, await emailOf(buyer))).toHaveLength(1)
  })
})

describe('what a promo code brought', () => {
  /** Each code's text, places used, tickets sold and sales, in alphabetical order. */
  async function broughtBy(org: PaidOrg) {
    return (await codesOf(org))
      .map(({ code, usedCount, soldCount, salesCents }) => [code, usedCount, soldCount, salesCents])
      .sort()
  }

  /** An Event where NEWSLETTER, which covers VIP only, and MARIA, without a discount, sold paid tickets. */
  async function sold() {
    const org = await orgWithPaidTicketType()
    await addPromoCode(org.owner, org, {
      code: 'NEWSLETTER',
      discount: quarterOff,
      ticketTypeIds: [org.paidTicketTypeId],
      maxTickets: 10,
    })
    await addPromoCode(org.owner, org, { code: 'MARIA' })
    const pay = async (tickets: ReturnType<typeof vips>, promoCode: string) => {
      const { checkoutId } = await buy(await buyerOf(org), org, { tickets, promoCode })
      await deliverStripeWebhook(checkoutCompleted(org.accountId, checkoutId), org.mailer)
    }
    await pay(mixed(org, 2), 'NEWSLETTER')
    await pay(vips(org, 1), 'MARIA')
    return org
  }

  it('is its tickets sold and the prices they sold at, without the tickets it does not cover or another code brought', async () => {
    const org = await sold()

    expect(await broughtBy(org)).toEqual([
      ['MARIA', 1, 1, 12100],
      ['NEWSLETTER', 2, 2, 18150],
    ])
  })

  it('counts an unpaid Checkout as places used only, until it expires', async () => {
    const org = await sold()
    const held = await buy(await buyerOf(org), org, {
      tickets: vips(org, 3),
      promoCode: 'NEWSLETTER',
    })

    expect((await broughtBy(org))[1]).toEqual(['NEWSLETTER', 5, 2, 18150])
    await deliverStripeWebhook(checkoutExpired(org.accountId, held.checkoutId), org.mailer)
    expect((await broughtBy(org))[1]).toEqual(['NEWSLETTER', 2, 2, 18150])
  })

  it('drops a cancelled ticket, and every ticket of a cancelled Event', async () => {
    const org = await sold()
    const ticket = (await registrationsOf(org)).find(({ priceCents }) => priceCents === 9075)

    await call(
      event.cancelAttendeeRegistration,
      { orgSlug: org.slug, code: org.code, registrationId: ticket?.id ?? '' },
      { context: { ...org.owner, payments: org.payments, mailer: org.mailer } },
    )
    expect(await broughtBy(org)).toEqual([
      ['MARIA', 1, 1, 12100],
      ['NEWSLETTER', 1, 1, 9075],
    ])

    await cancelEvent(org.owner, org, await versionOf(org))
    expect(await broughtBy(org)).toEqual([
      ['MARIA', 0, 0, 0],
      ['NEWSLETTER', 0, 0, 0],
    ])
  })

  it('stays with the code an edit or a turn off returns', async () => {
    const org = await sold()
    const [, stored] = await codesOf(org)
    const at = { orgSlug: org.slug, code: org.code }
    const brought = { usedCount: 2, soldCount: 2, salesCents: 18150 }

    const edited = await updatePromoCode(org.owner, org, stored ?? { id: '', version: 0 }, {
      code: 'NEWSLETTER',
    })
    expect(edited).toMatchObject(brought)
    await expect(
      call(
        event.turnPromoCode,
        { ...at, promoCodeId: edited.id, on: false },
        { context: org.owner },
      ),
    ).resolves.toMatchObject(brought)
  })
})

describe('an Order that a promo code makes free', () => {
  it('completes without Stripe or terms, emails the Buyer, and a cancel frees its place on the code', async () => {
    const org = await orgWithPaidTicketType()
    await setTermsUrl(org, 'https://acme.example/terms')
    await addPromoCode(org.owner, org, { code: 'GUEST', discount: free, maxTickets: 1 })
    const buyer = await buyerOf(org)

    await expect(
      register(buyer, org.code, org.paidTicketTypeId, { promoCode: 'GUEST' }),
    ).resolves.toEqual({ checkoutUrl: null })

    expect(org.payments.checkouts).toEqual([])
    expect(await registrationsOf(org)).toMatchObject([
      { status: 'active', priceCents: 0, vatAmountCents: 0 },
    ])
    expect(sentTo(buyer.mailer, await emailOf(buyer))).toHaveLength(1)
    expect(await usedOf(org)).toEqual([1])

    await cancelOwnTicket(buyer, org.code)
    expect(await usedOf(org)).toEqual([0])
  })

  it('adds a ticket for a registered Buyer', async () => {
    const org = await orgWithPaidTicketType()
    await addPromoCode(org.owner, org, { code: 'GUEST', discount: free })
    const buyer = await buyerOf(org)
    await register(buyer, org.code, org.ticketTypeId)
    const add = (promoCode?: string) =>
      call(
        event.register,
        { code: org.code, tickets: vips(org, 1), additional: true, promoCode },
        { context: buyer },
      )

    await expect(add()).rejects.toMatchObject({ code: 'EVENT_CONFLICT' })
    await expect(add('GUEST')).resolves.toEqual({ checkoutUrl: null })
    expect(await registrationsOf(org)).toHaveLength(2)
  })
})

describe('the public page with a promo code', () => {
  const pricesOf = ({ event }: Awaited<ReturnType<typeof view>>) =>
    event.ticketTypes.map(({ name, priceCents, fullPriceCents }) => [
      name,
      priceCents,
      fullPriceCents,
    ])
  const full = [
    ['General admission', 0, 0],
    ['VIP', 12100, 12100],
  ]

  it('has the prices after a working discount, what the code gives and nothing else about it', async () => {
    const org = await orgWithPaidTicketType()
    await addPromoCode(org.owner, org, { code: 'OTHER', discount: free })
    await addPromoCode(org.owner, org, {
      code: 'EARLY',
      discount: quarterOff,
      ticketTypeIds: [org.paidTicketTypeId],
      maxTickets: 5,
      endsAt: '2098-01-01T00:00',
    })

    const page = await view(await signedInPerson('Visitor'), org.code, 'early')

    expect(pricesOf(page)).toEqual([
      ['General admission', 0, 0],
      ['VIP', 9075, 12100],
    ])
    expect(page.event.promoCode).toEqual({
      state: 'working',
      code: 'EARLY',
      discount: quarterOff,
      ticketTypes: ['VIP'],
    })
    expect(JSON.stringify(page)).not.toContain('OTHER')
  })

  it.each([
    ['ended', states.ended, { state: 'ended', code: 'EARLY' }],
    ['used up', { maxTickets: 1 }, { state: 'used_up', code: 'EARLY' }],
    [
      'scheduled',
      states.scheduled,
      { state: 'scheduled', code: 'EARLY', startsAt: states.scheduled.startsAt },
    ],
    ['off', states.off, { state: 'invalid' }],
  ])('has full prices and says why while the discount code is %s', async (_, change, shown) => {
    const org = await orgWithPaidTicketType()
    const { id } = await addPromoCode(org.owner, org, { code: 'EARLY', discount: quarterOff })
    await buy(await buyerOf(org), org, { promoCode: 'EARLY' })
    await changeCode(org, id, change)

    const page = await view(org.owner, org.code, 'early')

    expect(pricesOf(page)).toEqual(full)
    expect(page.event.promoCode).toEqual(shown)
  })

  it.each([
    ['working', {}, true],
    ['off', states.off, false],
    ['ended', states.ended, false],
    ['scheduled', states.scheduled, false],
    ['used up', { maxTickets: 1 }, false],
  ])('says only that a code gives no discount, and whether it works, while it is %s', async (_, change, works) => {
    const org = await orgWithPaidTicketType()
    const { id } = await addPromoCode(org.owner, org, {
      code: 'MARIA',
      ticketTypeIds: [org.paidTicketTypeId],
    })
    await buy(await buyerOf(org), org, { promoCode: 'MARIA' })
    if (Object.keys(change).length) await changeCode(org, id, change)

    const page = await view(org.owner, org.code, 'MARIA')

    expect(pricesOf(page)).toEqual(full)
    expect(page.event.promoCode).toEqual({ state: 'without_discount', code: 'MARIA', works })
  })

  it.each([
    ['nobody has', 'NOBODYS'],
    ["another Org's Event has", 'THEIRS'],
    ['no code can be', 'not a code!'],
  ])('answers a code %s exactly as one that is off', async (_, promoCode) => {
    const org = await orgWithPaidTicketType()
    const other = await orgWithPublishedEvent()
    await addPromoCode(other.owner, other, { code: 'THEIRS', discount: free })
    const { id } = await addPromoCode(org.owner, org, { code: 'EARLY', discount: free })
    await changeCode(org, id, states.off)

    const page = await view(org.owner, org.code, promoCode)

    expect(page).toEqual(await view(org.owner, org.code, 'EARLY'))
    expect(page.event.promoCode).toEqual({ state: 'invalid' })
  })

  it("isn't found with a code while the Event is a Draft", async () => {
    const draft = await orgWithPublishedEvent({}, { draft: true })
    await addPromoCode(draft.owner, draft, { code: 'THEIRS', discount: free })

    await expect(view(draft.owner, draft.code, 'THEIRS')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
  })
})

describe('whether the public page offers to type a promo code', () => {
  it.each([
    ['works', {}, true],
    ['works until later', { endsAt: new Date('2098-01-01T00:00:00Z') }, true],
    ['works, with places left', { maxTickets: 2 }, true],
    ['is off', states.off, false],
    ['has ended', states.ended, false],
    ["hasn't started", states.scheduled, false],
    ['is used up', { maxTickets: 1 }, false],
    ['gives no discount', { discountBp: null }, false],
  ])('when its only code %s', async (_, change, offers) => {
    const org = await orgWithPaidTicketType()
    const other = await orgWithPublishedEvent()
    await addPromoCode(other.owner, other, { code: 'THEIRS', discount: free })
    const { id } = await addPromoCode(org.owner, org, { code: 'EARLY', discount: quarterOff })
    await buy(await buyerOf(org), org, { promoCode: 'EARLY' })
    if (Object.keys(change).length) await changeCode(org, id, change)

    const page = await view(await signedInPerson('Visitor'), org.code)

    expect(page.event).toMatchObject({ offersPromoCode: offers, promoCode: null })
    expect(JSON.stringify(page)).not.toContain('EARLY')
  })
})

describe("the address Stripe's page returns a leaving Buyer to", () => {
  const returnsTo = (org: PaidOrg) => org.payments.checkouts.at(-1)?.cancelUrl

  it('has the code of the Order, also when its Checkout is started again', async () => {
    const org = await orgWithPaidTicketType()
    const { id } = await addPromoCode(org.owner, org, { code: 'EARLY', discount: quarterOff })
    const buyer = await buyerOf(org)
    const page = `http://localhost:3000/events/${org.eventSlug}?code=EARLY`

    await buy(buyer, org, { promoCode: ' early ' })
    expect(returnsTo(org)).toBe(page)

    await changeCode(org, id, states.ended)
    await call(event.startCheckoutAgain, { code: org.code }, { context: buyer })
    expect(org.payments.checkouts).toHaveLength(2)
    expect(returnsTo(org)).toBe(page)
  })

  it("has the page's code when it covers none of the tickets, also when the Checkout is started again", async () => {
    const org = await orgWithPaidTicketType()
    await addPromoCode(org.owner, org, {
      code: 'EARLY',
      discount: quarterOff,
      ticketTypeIds: [org.ticketTypeId],
    })
    const buyer = await buyerOf(org)
    const page = `http://localhost:3000/events/${org.eventSlug}?code=EARLY`

    await buy(buyer, org, { promoCode: 'EARLY' })
    expect(returnsTo(org)).toBe(page)

    await call(event.startCheckoutAgain, { code: org.code, promoCode: 'EARLY' }, { context: buyer })
    expect(org.payments.checkouts).toHaveLength(2)
    expect(returnsTo(org)).toBe(page)
  })

  it('has a code without a discount that is short of places for the Order', async () => {
    const org = await orgWithPaidTicketType()
    await addPromoCode(org.owner, org, { code: 'MARIA', maxTickets: 1 })

    await buy(await buyerOf(org), org, { tickets: vips(org, 2), promoCode: 'MARIA' })

    expect(returnsTo(org)).toBe(`http://localhost:3000/events/${org.eventSlug}?code=MARIA`)
  })
})
