import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseEnv } from 'node:util'
import { databaseName, localDatabase, worktreeEnv } from './worktree.mjs'

test('a worktree keeps the main settings and gets its own database and app address', () => {
  const main = [
    '# comment',
    'DATABASE_URL="postgres://venuta:venuta@localhost:5432/venuta"',
    'BETTER_AUTH_URL=http://localhost:3000',
    'STRIPE_SECRET_KEY=sk_test_a=b',
    '# TEST_DATABASE_URL="unused"',
  ].join('\n')
  assert.deepEqual(
    { ...parseEnv(worktreeEnv(main, 'venuta_t3_1a2b', 41234)) },
    {
      STRIPE_SECRET_KEY: 'sk_test_a=b',
      DATABASE_URL: 'postgres://venuta:venuta@localhost:5432/venuta_t3_1a2b',
      E2E_PORT: '41234',
      BETTER_AUTH_URL: 'http://localhost:41234',
    },
  )
})

test('a folder name becomes a database name Postgres does not cut short', () => {
  assert.equal(databaseName('t3-7ad6143f-8277e06E'), 'venuta_t3_7ad6143f_8277e06e')
  assert.ok(`${databaseName('x'.repeat(100))}_before`.length <= 63)
})

test('only a local database may be dropped', () => {
  assert.equal(localDatabase('postgres://u:p@localhost:5432/venuta_a'), 'venuta_a')
  for (const url of [
    'postgres://u:p@ep-x.eu-central-1.aws.neon.tech/venuta',
    'postgres://u:p@localhost:5432/postgres',
    'postgres://u:p@localhost:5432/',
    'postgres://u:p@localhost:5432/a%22b',
  ])
    assert.throws(() => localDatabase(url))
})
