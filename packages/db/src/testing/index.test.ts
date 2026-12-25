import { once } from 'node:events'
import { setTimeout } from 'node:timers/promises'
import pg from 'pg'
import { expect, it, vi } from 'vitest'
import { createEmptyTestDatabase } from './index.ts'

it('lets connections that are still closing leave before it drops the database', async () => {
  const database = await createEmptyTestDatabase()
  const pool = new pg.Pool({ connectionString: database.url })
  const client = await pool.connect()
  const close = client.end.bind(client)
  vi.spyOn(client, 'end').mockImplementation(() => setTimeout(100).then(() => close()))
  client.release()
  // Rejects if the connection emits an error before it ends.
  const closed = once(client, 'end')

  await pool.end()
  await Promise.all([database.drop(), closed])
})

it('refuses to drop a database that still has an open connection', async () => {
  const database = await createEmptyTestDatabase()
  const client = new pg.Client({ connectionString: database.url })
  await client.connect()

  try {
    await expect(database.drop()).rejects.toThrow(
      `database "${new URL(database.url).pathname.slice(1)}" is being accessed by other users`,
    )
  } finally {
    await client.end()
    await database.drop()
  }
})
