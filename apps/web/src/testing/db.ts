import { createDb, type Db } from '@venuta/db'
import { inject } from 'vitest'

// Opened on first use and closed by setup.ts after each test file.
let pool: Db | undefined
let secondPool: Db | undefined

/** The test file's database client; a pool per call would exhaust Postgres's connections. */
export function testDb() {
  pool ??= createDb(inject('databaseUrl'))
  return pool
}

/** A second pool, for tests that need two calls in a race on separate connections. */
export function secondTestDb() {
  secondPool ??= createDb(inject('databaseUrl'))
  return secondPool
}

/** Closes the test file's pools. */
export async function closeTestDb() {
  const open = [pool, secondPool]
  pool = undefined
  secondPool = undefined
  await Promise.all(open.map((db) => db?.$client.end()))
}
