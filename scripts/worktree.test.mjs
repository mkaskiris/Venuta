import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseEnv } from 'node:util'
import { localDatabase, worktreeEnv, worktreeOwn } from './worktree.mjs'

test('a worktree keeps the main settings and gets its own database and app address', () => {
  const main = [
    '# comment',
    'DATABASE_URL="postgres://venuta:venuta@localhost:5432/venuta"',
    'BETTER_AUTH_URL=http://localhost:3000',
    'STRIPE_SECRET_KEY=sk_test_a=b',
    '# TEST_DATABASE_URL="unused"',
  ].join('\n')
  assert.deepEqual(
    { ...parseEnv(worktreeEnv(main, { database: 'venuta_t3_1a2b', port: 41234 })) },
    {
      STRIPE_SECRET_KEY: 'sk_test_a=b',
      DATABASE_URL: 'postgres://venuta:venuta@localhost:5432/venuta_t3_1a2b',
      E2E_PORT: '41234',
      BETTER_AUTH_URL: 'http://localhost:41234',
    },
  )
})

test('worktrees whose folder names look alike get different databases', () => {
  const folders = ['/a/feature-a', '/a/feature_a', '/b/feature-a', '/a/before', '/a/Before']
  const long = ['x', 'y'].map((end) => `/a/${'x'.repeat(100)}${end}`)
  const names = [...folders, ...long].map((root) => worktreeOwn(root).database)
  assert.equal(new Set(names).size, names.length)
  for (const name of names) {
    assert.match(name, /^venuta_\w+_[0-9a-f]{8}$/)
    assert.ok(`${name}_before`.length <= 63)
  }
  assert.deepEqual(worktreeOwn('/a/feature-a'), worktreeOwn('/a/feature-a'))
})

test("only this checkout's own local database may be touched", () => {
  const own = 'postgres://u:p@localhost:5432/venuta_a'
  assert.equal(localDatabase(own), 'venuta_a')
  assert.equal(localDatabase(own, 'venuta_a'), 'venuta_a')
  assert.throws(() => localDatabase('postgres://u:p@127.0.0.1:5432/venuta', 'venuta_a'))
  for (const url of [
    'postgres://u:p@ep-x.eu-central-1.aws.neon.tech/venuta',
    'postgres://u:p@localhost:5432/venuta?host=ep-x.eu-central-1.aws.neon.tech',
    'postgres://u:p@localhost:5432/postgres',
    'postgres://u:p@localhost:5432/',
    'postgres://u:p@localhost:5432/a%22b',
  ])
    assert.throws(() => localDatabase(url))
})
