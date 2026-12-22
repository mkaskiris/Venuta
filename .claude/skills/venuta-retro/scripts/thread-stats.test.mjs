// Run: pnpm test:tooling (part of pnpm verify).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./thread-stats.mjs', import.meta.url))
const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))

const run = (...args) => {
  const { stdout, stderr, status } = spawnSync('node', [script, ...args], {
    encoding: 'utf8',
    env: { ...process.env, CODEX_HOME: fixture('codex') },
  })
  assert.equal(status, 0, stderr)
  return stdout
}
/** Table rows keyed by their first cell; cells are Task, Model, Active, Input, Output, Cache read, Cache write, Cost. */
const rows = (out) =>
  Object.fromEntries(
    out
      .split('\n')
      .filter((l) => l.startsWith('| ') && !l.startsWith('| Who'))
      .map((l) => {
        const [who, ...cells] = l.slice(2, -2).split(' | ')
        return [who, cells]
      }),
  )

test('--all reports each factory step, its subagents and the total, with API-price cost', () => {
  const r = rows(run('--all', '--dir', fixture('factory')))
  // Opus 5.5: 10 in × $4 + 1.5k out × $20 + 220k cache read × $0.20 + 20k 1-hour write × $8, per M.
  // The reply split over two entries counts once.
  assert.deepEqual(r.implement, [
    'implement',
    'opus-5-5',
    '3.0 min',
    '10',
    '2k',
    '220k',
    '20k',
    '$0.23',
  ])
  // Sonnet 5.5: 100 in × $2 + 2k out × $10 + 10k 5-minute write × $2.50.
  assert.deepEqual(r['↳ venuta-scout'], [
    'map the area',
    'sonnet-5-5',
    '0.3 min',
    '100',
    '2k',
    '0',
    '10k',
    '$0.05',
  ])
  // Haiku 5.5: 100k in × $0.10 + 100k out × $0.50.
  assert.deepEqual(r.review, ['review', 'haiku-5-5', '0.5 min', '100k', '100k', '0', '0', '$0.06'])
  // Astra, matched by the job's folder: 100k in × $8 + 100k cache read × $0.40 + 1k out × $40, then a
  // request over 272k at 2x input and 1.5x output. The repeated count is one request.
  assert.deepEqual(r['review (Codex)'], [
    'c0de0001',
    'gpt-6.3-astra high',
    '2.0 min',
    '200k',
    '2k',
    '300k',
    '0',
    '$2.70',
  ])
  assert.deepEqual(r['**Total**'], [
    '3 sessions',
    '',
    '5.5 min',
    '300k',
    '106k',
    '520k',
    '30k',
    '$3.04',
  ])
})

test('a session reports its orchestrator and subagents with their total', () => {
  const r = rows(run('--dir', fixture('factory'), 'implement'))
  assert.equal(r.orchestrator[7], '$0.23')
  assert.equal(r['venuta-scout'][7], '$0.05')
  assert.deepEqual(r['**Total**'].slice(0, 3), ['subagent runs: 1', '', '3.0 min'])
  assert.equal(r['**Total**'][7], '$0.28')
})

test('a thread that shipped several PRs is reported as a whole', () => {
  const out = run('--dir', fixture('interactive'), 'session')
  // Both replies count, not only those since the last PR link.
  assert.deepEqual(rows(out)['**Total**'], [
    'subagent runs: 0',
    '',
    '2.0 min',
    '0',
    '3k',
    '0',
    '0',
    '$0.06',
  ])
  assert.match(out, /31\.0 min from first to last message/)
  assert.match(out, /waiting on you 29\.0 min/)
})

test('a session counts the Codex agents it delegated to, and not another thread that reused the task', () => {
  const out = run('--dir', fixture('delegating'), 'session')
  const r = rows(out)
  assert.deepEqual(r['review (Codex)'], [
    'Review round 0',
    'gpt-6.3-astra high',
    '2.0 min',
    '200k',
    '2k',
    '300k',
    '0',
    '$2.70',
  ])
  assert.deepEqual(r['**Total**'].slice(0, 3), ['subagent runs: 1', '', '4.0 min'])
  assert.equal(r['**Total**'][7], '$2.72')
  assert.doesNotMatch(out, /No price/)
})
