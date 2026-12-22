import { randomUUID } from 'node:crypto'
import { InMemoryImageStore, InMemoryMailer, InMemoryPayments } from '@venuta/core/testing'
import { sql } from 'drizzle-orm'
import { describe, expect, inject, it } from 'vitest'
import { newSignUp, testBaseUrl, testSecret } from '#/testing/auth'
import { testDb } from '#/testing/db'
import { createRequestScope } from './request-scope.server'

describe('request scope', () => {
  it('uses one connection per request and closes it afterwards', async () => {
    // Tag this test's connections so other test files on the same database don't count.
    const appName = `scope-${randomUUID()}`
    const url = new URL(inject('databaseUrl'))
    url.searchParams.set('application_name', appName)
    const observer = testDb()
    const openConnections = async () => {
      const result = await observer.execute<{ n: number }>(
        sql`select count(*)::int as n from pg_stat_activity where application_name = ${appName}`,
      )
      return result.rows[0]?.n
    }
    const newScope = () =>
      createRequestScope({
        databaseUrl: url.toString(),
        mailer: new InMemoryMailer(),
        imageStore: new InMemoryImageStore(),
        imageUrl: (key) => key,
        payments: new InMemoryPayments(),
        baseUrl: testBaseUrl,
        secret: testSecret,
      })

    for (let request = 0; request < 5; request++) {
      const scope = newScope()
      // Several queries in one request, through the same auth instance.
      for (let query = 0; query < 3; query++) {
        await scope
          .getAuth()
          .api.signInEmail({ body: { email: newSignUp().email, password: 'whatever-password' } })
          .catch(() => {})
      }
      // Procedures query through the same connection.
      await scope.getDb().execute(sql`select 1`)
      expect(scope.getAuth()).toBe(scope.getAuth())
      expect(await openConnections()).toBe(1)
      await scope.close()
    }

    await expect.poll(openConnections).toBe(0)
  })

  it('opens no connection when the database is never used', async () => {
    const scope = createRequestScope({
      databaseUrl: 'postgres://nobody@127.0.0.1:1/none',
      mailer: new InMemoryMailer(),
      imageStore: new InMemoryImageStore(),
      imageUrl: (key) => key,
      payments: new InMemoryPayments(),
      baseUrl: testBaseUrl,
      secret: testSecret,
    })

    await expect(scope.close()).resolves.toBeUndefined()
  })
})
