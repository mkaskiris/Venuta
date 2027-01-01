import { expect, it } from 'vitest'
import { namesEachOnce } from './names-each-once.ts'

it('rejects a reorder that repeats an item even when every item is present', () => {
  expect(namesEachOnce(['a', 'b', 'b'], new Set(['a', 'b']))).toBe(false)
})
