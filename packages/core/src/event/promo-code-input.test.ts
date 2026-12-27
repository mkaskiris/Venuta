import { describe, expect, it } from 'vitest'
import { parseMoney, parsePercentage } from './currency.ts'
import { promoCodeEdit, promoCodeInput } from './promo-code-input.ts'

const valid = {
  code: 'NEWSLETTER20',
  discount: { kind: 'percentage', bp: 2000 },
  ticketTypeIds: null,
  maxTickets: null,
  startsAt: null,
  endsAt: null,
}

describe('promoCodeInput', () => {
  it.each([
    ['a code in capitals, trimmed', { code: ' early-bird_1 ' }, { code: 'EARLY-BIRD_1' }],
    ['the shortest code', { code: 'ab' }, { code: 'AB' }],
    ['the longest code', { code: 'a'.repeat(40) }, { code: 'A'.repeat(40) }],
    ['no discount', { discount: null }, {}],
    [
      '"10.5" percent',
      { discount: { kind: 'percentage', bp: parsePercentage('10.5') } },
      { discount: { kind: 'percentage', bp: 1050 } },
    ],
    ['the lowest percentage', { discount: { kind: 'percentage', bp: 1 } }, {}],
    ['100 percent', { discount: { kind: 'percentage', bp: 10_000 } }, {}],
    [
      '"15,00" as an amount',
      { discount: { kind: 'amount', cents: parseMoney('15,00') } },
      { discount: { kind: 'amount', cents: 1500 } },
    ],
    ['the largest amount', { discount: { kind: 'amount', cents: 100_000_000 } }, {}],
    ['a Ticket Type named twice, once', { ticketTypeIds: ['a', 'a'] }, { ticketTypeIds: ['a'] }],
    ['the lowest ticket limit', { maxTickets: 1 }, {}],
    ['the highest ticket limit', { maxTickets: 1_000_000 }, {}],
    [
      'a period that has started',
      { startsAt: new Date('2020-01-01T00:00Z'), endsAt: new Date('2099-01-01T00:00Z') },
      {},
    ],
  ])('accepts %s', (_, change, parsed) => {
    expect(promoCodeInput.parse({ ...valid, ...change })).toEqual({
      ...valid,
      ...change,
      ...parsed,
    })
  })

  it.each([
    ['a code of 1 character', { code: 'A' }, 'code'],
    ['a code of 41 characters', { code: 'A'.repeat(41) }, 'code'],
    ['a code with a space', { code: 'EARLY BIRD' }, 'code'],
    // It has 2 letters once in capitals.
    ['a code with a letter beyond A to Z', { code: 'ß' }, 'code'],
    ['0 percent', { discount: { kind: 'percentage', bp: 0 } }, 'discount.bp'],
    ['over 100 percent', { discount: { kind: 'percentage', bp: 10_001 } }, 'discount.bp'],
    [
      'a percentage with 3 decimals',
      { discount: { kind: 'percentage', bp: parsePercentage('10.555') } },
      'discount.bp',
    ],
    ['an amount of 0', { discount: { kind: 'amount', cents: 0 } }, 'discount.cents'],
    [
      'an amount over the highest price',
      { discount: { kind: 'amount', cents: 100_000_001 } },
      'discount.cents',
    ],
    ['no Ticket Type', { ticketTypeIds: [] }, 'ticketTypeIds'],
    ['a ticket limit of 0', { maxTickets: 0 }, 'maxTickets'],
    ['a ticket limit over 1,000,000', { maxTickets: 1_000_001 }, 'maxTickets'],
    [
      'an end at the start',
      { startsAt: new Date('2099-01-01T00:00Z'), endsAt: new Date('2099-01-01T00:00Z') },
      'endsAt',
    ],
    ['an end in the past', { endsAt: new Date('2020-01-01T00:00Z') }, 'endsAt'],
  ])('refuses %s', (_, change, path) => {
    const { error } = promoCodeInput.safeParse({ ...valid, ...change })
    expect(error?.issues.map((issue) => issue.path.join('.'))).toEqual([path])
  })
})

describe('promoCodeEdit', () => {
  it('accepts an end in the past, but not at the start', () => {
    const ended = { ...valid, endsAt: new Date('2020-01-01T00:00Z') }

    expect(promoCodeEdit.parse(ended)).toEqual(ended)
    expect(promoCodeEdit.safeParse({ ...ended, startsAt: ended.endsAt }).success).toBe(false)
  })
})
