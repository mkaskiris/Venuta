// Run: pnpm test:tooling (part of pnpm verify).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./thread-stats.mjs', import.meta.url))
const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))

const codexHome = mkdtempSync(join(tmpdir(), 'thread-stats-'))
after(() => rmSync(codexHome, { recursive: true, force: true }))

const codexSession = [
  ['session_meta', { id: 'c0de0001-a', cwd: '/work/job/workspace' }],
  ['turn_context', { model: 'gpt-6.3-astra', effort: 'high' }],
  ['response_item', { role: 'user', content: [{ text: 'Your step is to review the change.' }] }],
  [
    'event_msg',
    {
      type: 'token_count',
      info: {
        total_token_usage: { total_tokens: 201_000 },
        last_token_usage: {
          input_tokens: 200_000,
          cached_input_tokens: 100_000,
          output_tokens: 1000,
        },
      },
    },
  ],
].map(([type, payload], i) =>
  JSON.stringify({ timestamp: `2026-12-08T11:1${i}:00Z`, type, payload }),
)
mkdirSync(join(codexHome, 'sessions'))
writeFileSync(join(codexHome, 'sessions/rollout-1.jsonl'), `${codexSession.join('\n')}\n`)

const run = (...args) => {
  const { stdout, stderr, status } = spawnSync('node', [script, ...args], {
    encoding: 'utf8',
    env: { ...process.env, CODEX_HOME: codexHome },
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
  // Astra: 100k in × $8 + 1k out × $40 + 100k cache read × $0.40.
  assert.equal(r['review (Codex)'][7], '$0.88')
  assert.deepEqual(r['**Total**'], [
    '3 sessions',
    '',
    '6.5 min',
    '200k',
    '105k',
    '320k',
    '30k',
    '$1.22',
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
