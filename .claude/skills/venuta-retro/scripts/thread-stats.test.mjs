// Run: pnpm test:tooling (part of pnpm verify).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./thread-stats.mjs', import.meta.url))
const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))

const codexHome = mkdtempSync(join(tmpdir(), 'thread-stats-'))
after(() => rmSync(codexHome, { recursive: true, force: true }))

/** Writes a Codex session of two requests, two minutes long, the first one's count repeated. */
function codexSession(file, { id, start, cwd = '/repo', prompt, source = 'user' }) {
  const line = (minute, type, payload) =>
    JSON.stringify({
      timestamp: new Date(Date.parse(start) + minute * 60_000).toISOString(),
      type,
      payload,
    })
  const request = (minute, input_tokens, cached_input_tokens, total_tokens) =>
    line(minute, 'event_msg', {
      type: 'token_count',
      info: {
        total_token_usage: { total_tokens },
        last_token_usage: { input_tokens, cached_input_tokens, output_tokens: 1000 },
      },
    })
  const path = join(codexHome, file)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(
    path,
    `${[
      line(0, 'session_meta', { id, cwd, thread_source: source }),
      line(0, 'turn_context', { model: 'gpt-6.3-astra', effort: 'high' }),
      line(0, 'response_item', { role: 'user', content: [{ text: prompt }] }),
      request(1, 200_000, 100_000, 201_000),
      request(1, 200_000, 100_000, 201_000),
      request(2, 300_000, 200_000, 502_000),
    ].join('\n')}\n`,
  )
}
// The factory fixture's job and its approval check, and another job's review.
const step = 'You are an engineer.\nYour step is to review the change on this branch.'
const job = { id: 'c0de0001-a', start: '2026-12-08T11:10:00Z', prompt: step }
const cwd = '/work/job/workspace'
codexSession('sessions/2026/12/08/rollout-job.jsonl', { ...job, cwd })
codexSession('sessions/2026/12/08/rollout-approval.jsonl', {
  ...job,
  cwd,
  source: 'guardian_review',
})
codexSession('sessions/2026/12/08/rollout-other.jsonl', { ...job, cwd: '/work/other/workspace' })
// The delegating fixture's review, and other threads that reused its brief.
const prompt = '[T3 Code: sent by a thread.]\n\nReview the branch.\nReport blockers.'
const review = { id: 'c0de0002-a', start: '2026-12-09T11:10:00Z', prompt }
codexSession('archived_sessions/rollout-review.jsonl', review)
codexSession('sessions/rollout-reused-before.jsonl', { ...review, start: '2026-12-09T09:10:00Z' })
codexSession('sessions/rollout-reused-after.jsonl', { ...review, start: '2026-12-09T16:10:00Z' })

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
  const r = rows(run('--dir', fixture('delegating'), 'session'))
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
})
