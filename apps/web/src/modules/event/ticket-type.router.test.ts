import { call } from '@orpc/server'
import type { TicketTypeInput } from '@venuta/core'
import { describe, expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { contextOf, ownedOrg, refusals, signedInPerson } from '#/testing/auth'
import {
  cancelEvent,
  moveEvent,
  orgWithPublishedEvent,
  past,
  register,
  ticketTypesOf,
  versionOf,
} from '#/testing/event'
import { connectStripe } from '#/testing/organization'
import { event } from './event.router'

type Org = Awaited<ReturnType<typeof orgWithPublishedEvent>>

const vip: TicketTypeInput = {
  name: 'VIP',
  description: 'Lounge access',
  priceCents: 0,
  vatRateBp: 2100,
  capacity: 20,
}

function list(context: ORPCContext, org: Org) {
  return call(event.ticketTypes, { orgSlug: org.slug, code: org.code }, { context })
}

function add(context: ORPCContext, org: Org, ticketType: TicketTypeInput = vip) {
  return call(event.addTicketType, { orgSlug: org.slug, code: org.code, ticketType }, { context })
}

function update(
  context: ORPCContext,
  org: Org,
  ticket: { id: string; version: number },
  ticketType: TicketTypeInput,
) {
  return call(
    event.updateTicketType,
    {
      orgSlug: org.slug,
      code: org.code,
      ticketTypeId: ticket.id,
      version: ticket.version,
      ticketType,
    },
    { context },
  )
}

function remove(context: ORPCContext, org: Org, ticketTypeId: string) {
  return call(
    event.deleteTicketType,
    { orgSlug: org.slug, code: org.code, ticketTypeId },
    { context },
  )
}

/** An Org's Draft Event with its "General admission" and a VIP Ticket Type. */
async function withVip() {
  const org = await orgWithPublishedEvent({}, { draft: true })
  const added = await add(org.owner, org)
  return { org, added }
}

describe('event.ticketTypes', () => {
  it('lists the Event’s Ticket Types, first created first, starting with a free "General admission"', async () => {
    const { org, added } = await withVip()

    expect(await list(org.owner, org)).toEqual([
      {
        id: org.ticketTypeId,
        name: 'General admission',
        description: '',
        priceCents: 0,
        vatRateBp: 0,
        capacity: null,
        registeredCount: 0,
        version: 0,
      },
      added,
    ])
  })

  it.each(refusals(null))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithPublishedEvent()
    const context = await contextOf(caller, org)

    const listed = list(context, org)

    if (refusal) await expect(listed).rejects.toMatchObject({ code: refusal })
    else await expect(listed).resolves.toHaveLength(1)
  })
})

describe('event.addTicketType', () => {
  it('adds a Ticket Type with its VAT rate and capacity', async () => {
    const { org, added } = await withVip()

    expect(added).toEqual({ id: expect.any(String), ...vip, registeredCount: 0, version: 0 })
    expect(await ticketTypesOf(org.owner, org.id)).toHaveLength(2)
  })

  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithPublishedEvent()
    const context = await contextOf(caller, org)

    const added = add(context, org)

    if (refusal) await expect(added).rejects.toMatchObject({ code: refusal })
    else await expect(added).resolves.toMatchObject({ name: 'VIP' })
    expect(await ticketTypesOf(org.owner, org.id)).toHaveLength(refusal ? 1 : 2)
  })

  it.each([
    ['a VAT rate over 100%', { vatRateBp: 10_001 }],
    ['a negative price', { priceCents: -1 }],
    ['a blank name', { name: ' ' }],
  ])('refuses %s with BAD_REQUEST', async (_, change) => {
    const org = await orgWithPublishedEvent()

    await expect(add(org.owner, org, { ...vip, ...change })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    })
    expect(await ticketTypesOf(org.owner, org.id)).toHaveLength(1)
  })
})

describe('a price above 0', () => {
  const paid = { ...vip, priceCents: 12100 }

  it.each([
    ['no Stripe account', null],
    ['an account still onboarding', 'onboarding_incomplete'],
    ['an account Stripe restricted', 'restricted'],
  ] as const)('is refused with PAYMENTS_NOT_ENABLED with %s', async (_, state) => {
    const org = await orgWithPublishedEvent()
    if (state) await connectStripe(org, { state })

    await expect(add(org.owner, org, paid)).rejects.toMatchObject({
      code: 'PAYMENTS_NOT_ENABLED',
      defined: true,
    })
    const [general] = await list(org.owner, org)
    if (!general) throw new Error('No Ticket Type')
    await expect(update(org.owner, org, general, paid)).rejects.toMatchObject({
      code: 'PAYMENTS_NOT_ENABLED',
    })
    expect(await ticketTypesOf(org.owner, org.id)).toMatchObject([{ priceCents: 0 }])
  })

  it('is kept by an edit that leaves it, even while Stripe is unreachable; a new one is refused', async () => {
    const org = await orgWithPublishedEvent()
    const accountId = await connectStripe(org)
    const added = await add(org.owner, org, paid)
    org.payments.accounts.delete(accountId)

    const renamed = await update(org.owner, org, added, { ...paid, name: 'VIP lounge' })

    expect(renamed).toMatchObject({ name: 'VIP lounge', priceCents: 12100 })
    await expect(
      update(org.owner, org, renamed, { ...paid, priceCents: 15000 }),
    ).rejects.toMatchObject({ code: 'PAYMENTS_NOT_ENABLED' })
  })

  it('is taken once the Stripe account can take payments, read live', async () => {
    const org = await orgWithPublishedEvent()
    const accountId = await connectStripe(org, { state: 'restricted' })
    await expect(add(org.owner, org, paid)).rejects.toMatchObject({ code: 'PAYMENTS_NOT_ENABLED' })

    org.payments.update(accountId, { state: 'can_take_payments' })

    await expect(add(org.owner, org, paid)).resolves.toMatchObject({ priceCents: 12100 })
  })
})

describe('event.updateTicketType', () => {
  it('renames and re-prices it, bumping its version', async () => {
    const { org, added } = await withVip()
    await connectStripe(org)

    const updated = await update(org.owner, org, added, {
      name: 'VIP lounge',
      description: '',
      priceCents: 5000,
      vatRateBp: 1950,
      capacity: null,
    })

    expect(updated).toEqual({
      id: added.id,
      name: 'VIP lounge',
      description: '',
      priceCents: 5000,
      vatRateBp: 1950,
      capacity: null,
      registeredCount: 0,
      version: 1,
    })
    expect((await list(org.owner, org))[1]).toEqual(updated)
  })

  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const { org, added } = await withVip()
    const context = await contextOf(caller, org)

    const updated = update(context, org, added, { ...vip, name: 'Renamed' })

    if (refusal) await expect(updated).rejects.toMatchObject({ code: refusal })
    else await expect(updated).resolves.toMatchObject({ name: 'Renamed' })
    expect((await ticketTypesOf(org.owner, org.id))[1]?.name).toBe(refusal ? 'VIP' : 'Renamed')
  })

  it('refuses a second save from the same version with TICKET_TYPE_CONFLICT, writing nothing', async () => {
    const { org, added } = await withVip()

    await update(org.owner, org, added, { ...vip, name: 'First save' })
    const second = update(org.owner, org, added, { ...vip, name: 'Second save' })

    await expect(second).rejects.toMatchObject({ code: 'TICKET_TYPE_CONFLICT', defined: true })
    expect((await ticketTypesOf(org.owner, org.id))[1]).toMatchObject({
      name: 'First save',
      version: 1,
    })
  })

  it('takes an edit made before a Registration, which changes no field the form sends', async () => {
    const org = await orgWithPublishedEvent({ capacity: 5 })
    const [general] = await list(org.owner, org)
    if (!general) throw new Error('No Ticket Type')
    await register(await signedInPerson('Ada'), org.code)

    const updated = await update(org.owner, org, general, { ...general, name: 'Standard' })

    expect(updated).toMatchObject({ name: 'Standard', registeredCount: 1 })
  })

  it.each([
    [2, 2, null],
    [2, 1, 'CAPACITY_BELOW_REGISTERED'],
    [2, null, null],
  ] as const)('with %i registered, takes capacity %s or refuses with %s', async (registered, capacity, refusal) => {
    const org = await orgWithPublishedEvent({ capacity: 5 })
    for (let i = 0; i < registered; i++) await register(await signedInPerson(`P${i}`), org.code)
    const [general] = await list(org.owner, org)
    if (!general) throw new Error('No Ticket Type')

    const updated = update(org.owner, org, general, { ...general, capacity })

    if (refusal) await expect(updated).rejects.toMatchObject({ code: refusal, defined: true })
    else await expect(updated).resolves.toMatchObject({ capacity })
    expect(await ticketTypesOf(org.owner, org.id)).toMatchObject([
      { capacity: refusal ? 5 : capacity },
    ])
  })
})

describe('event.deleteTicketType', () => {
  it('deletes a Ticket Type without Registrations', async () => {
    const { org, added } = await withVip()

    await remove(org.owner, org, added.id)

    expect(await list(org.owner, org)).toMatchObject([{ name: 'General admission' }])
  })

  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const { org, added } = await withVip()
    const context = await contextOf(caller, org)

    const removed = remove(context, org, added.id)

    if (refusal) await expect(removed).rejects.toMatchObject({ code: refusal })
    else await expect(removed).resolves.toBeUndefined()
    expect(await ticketTypesOf(org.owner, org.id)).toHaveLength(refusal ? 2 : 1)
  })

  it('refuses the Event’s last Ticket Type with LAST_TICKET_TYPE', async () => {
    const org = await orgWithPublishedEvent({}, { draft: true })

    await expect(remove(org.owner, org, org.ticketTypeId)).rejects.toMatchObject({
      code: 'LAST_TICKET_TYPE',
      defined: true,
    })
    expect(await ticketTypesOf(org.owner, org.id)).toHaveLength(1)
  })

  it.each([
    ['an active Registration', false],
    ['only a cancelled Registration', true],
  ])('refuses one with %s with TICKET_TYPE_HAS_REGISTRATIONS', async (_, cancelled) => {
    const org = await orgWithPublishedEvent()
    await add(org.owner, org)
    const attendee = await signedInPerson('Ada')
    await register(attendee, org.code)
    if (cancelled) await call(event.cancelRegistration, { code: org.code }, { context: attendee })

    await expect(remove(org.owner, org, org.ticketTypeId)).rejects.toMatchObject({
      code: 'TICKET_TYPE_HAS_REGISTRATIONS',
      defined: true,
    })
    expect(await ticketTypesOf(org.owner, org.id)).toHaveLength(2)
  })
})

describe('on a Cancelled or ended Event', () => {
  it.each([
    [
      'a Cancelled Event',
      'EVENT_CANCELLED',
      async (org: Org) => {
        await cancelEvent(org.owner, org, await versionOf(org))
      },
    ],
    [
      'a Published Event that has ended',
      'EVENT_ENDED',
      async (org: Org) => {
        await moveEvent(org.owner, org.id, past)
      },
    ],
  ] as const)('refuses every Ticket Type change to %s with %s', async (_, code, close) => {
    const org = await orgWithPublishedEvent()
    const added = await add(org.owner, org)
    await close(org)

    const results = await Promise.allSettled([
      add(org.owner, org),
      update(org.owner, org, added, { ...vip, name: 'Renamed' }),
      remove(org.owner, org, added.id),
    ])

    expect(results.map((result) => result.status === 'rejected' && result.reason.code)).toEqual([
      code,
      code,
      code,
    ])
    expect(await ticketTypesOf(org.owner, org.id)).toMatchObject([{}, { name: 'VIP' }])
  })

  it('changes those of a Draft Event that has ended', async () => {
    const { org, added } = await withVip()
    await moveEvent(org.owner, org.id, past)

    await expect(update(org.owner, org, added, { ...vip, name: 'Renamed' })).resolves.toMatchObject(
      { name: 'Renamed' },
    )
  })
})

describe('another Org', () => {
  it("can't read or change the first Org's Ticket Types, even as its owner by their codes", async () => {
    const { org, added } = await withVip()
    const other = await ownedOrg()
    const asOther = { ...org, slug: other.slug }

    const results = await Promise.allSettled([
      list(other.owner, asOther),
      add(other.owner, asOther),
      update(other.owner, asOther, added, { ...vip, name: 'Taken' }),
      remove(other.owner, asOther, added.id),
    ])

    expect(results.map((result) => result.status === 'rejected' && result.reason.code)).toEqual([
      'NOT_FOUND',
      'NOT_FOUND',
      'NOT_FOUND',
      'NOT_FOUND',
    ])
    expect(await ticketTypesOf(org.owner, org.id)).toMatchObject([{}, { name: 'VIP' }])
  })

  it("can't reach another Event's Ticket Type through its own Event", async () => {
    const { org, added } = await withVip()
    const mine = await orgWithPublishedEvent({}, { draft: true })

    const results = await Promise.allSettled([
      update(mine.owner, mine, added, { ...vip, name: 'Taken' }),
      remove(mine.owner, mine, added.id),
    ])

    expect(results.map((result) => result.status === 'rejected' && result.reason.code)).toEqual([
      'NOT_FOUND',
      'NOT_FOUND',
    ])
    expect(await ticketTypesOf(org.owner, org.id)).toMatchObject([{}, { name: 'VIP' }])
  })
})
