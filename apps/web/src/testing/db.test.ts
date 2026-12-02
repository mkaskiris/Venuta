import { sql } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { closeTestDb, secondTestDb, testDb } from './db'

describe('the test file database', () => {
  it('shares one pool between callers', () => {
    expect(testDb()).toBe(testDb())
    expect(secondTestDb()).toBe(secondTestDb())
    expect(secondTestDb()).not.toBe(testDb())
  })

  it('closes its pools and opens fresh ones afterwards', async () => {
    const first = testDb()
    const second = secondTestDb()
    await first.execute(sql`select 1`)
    await second.execute(sql`select 1`)

    await closeTestDb()

    expect(first.$client.ended).toBe(true)
    expect(second.$client.ended).toBe(true)
    expect(testDb()).not.toBe(first)
    await expect(testDb().execute(sql`select 1`)).resolves.toBeDefined()
  })
})
