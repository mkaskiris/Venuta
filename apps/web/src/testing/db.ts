import { createDb, type Db } from '@venuta/db'
import { createTestDatabase } from '@venuta/db/testing'
import { beforeAll, inject } from 'vitest'

// Opened on first use and closed by setup.ts after each test file.
let pool: Db | undefined
let secondPool: Db | undefined
let ownUrl: string | undefined

/** The test file's database client; a pool per call would exhaust Postgres's connections. */
export function testDb() {
  pool ??= createDb(ownUrl ?? inject('databaseUrl'))
  return pool
}

/** A second pool, for tests that need two calls in a race on separate connections. */
export function secondTestDb() {
  secondPool ??= createDb(ownUrl ?? inject('databaseUrl'))
  return secondPool
}

/** Closes the test file's pools. */
export async function closeTestDb() {
  const open = [pool, secondPool]
  pool = undefined
  secondPool = undefined
  await Promise.all(open.map((db) => db?.$client.end()))
}

/**
 * Gives the test file a database of its own. For a file that signs in with codes while its clock
 * is moved: reading a code, Better Auth deletes every expired one, so other files would lose theirs.
 */
export function isolateDatabase() {
  beforeAll(async () => {
    const database = await createTestDatabase()
    ownUrl = database.url
    return async () => {
      await closeTestDb()
      ownUrl = undefined
      await database.drop()
    }
  })
}
