import { describe, expect, it } from 'vitest'
import { nextTicketLook, type TicketLook } from './ticket-look.ts'

describe('nextTicketLook', () => {
  it.each<[string, TicketLook[], TicketLook]>([
    ['the first when none is taken', [], 'aurora'],
    ['the first free one, whatever order they were taken in', ['frost', 'aurora'], 'gold'],
    ['a freed one before a later one', ['aurora', 'frost', 'ember'], 'gold'],
    [
      'the last free one, however often others are used',
      ['aurora', 'aurora', 'gold', 'frost', 'ember'],
      'violet',
    ],
    [
      'the first again when each is taken once',
      ['violet', 'ember', 'frost', 'gold', 'aurora'],
      'aurora',
    ],
    [
      'the least used',
      ['aurora', 'aurora', 'gold', 'gold', 'frost', 'ember', 'ember', 'violet', 'violet'],
      'frost',
    ],
    [
      'the earliest of the least used',
      ['aurora', 'aurora', 'gold', 'gold', 'frost', 'ember', 'violet'],
      'frost',
    ],
  ])('gives %s', (_, taken, look) => {
    expect(nextTicketLook(taken)).toBe(look)
  })
})
