#!/usr/bin/env node
// Time, tokens and API-equivalent cost per agent in Claude Code sessions, from their transcripts.
// Usage: node .claude/skills/venuta-retro/scripts/thread-stats.mjs [session id, default the newest]
//        node .claude/skills/venuta-retro/scripts/thread-stats.mjs --all
// --all adds up every session in the project folder: a factory job runs one session per step.
// --dir <folder> reads that project folder instead of the current directory's.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

// A gap longer than this with nothing running is idle (a rate limit, a break), not work.
const IDLE_MS = 5 * 60_000

// API list prices in $ per million tokens. A cache write costs 1.25x input (5-minute TTL) or 2x (1 hour).
// Haiku 5.5's higher rate for prompts over 100K tokens is not modelled.
const PRICES = {
  'opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'opus-5-6': { input: 4, output: 20, cacheRead: 0.2 },
  'sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 },
  'fable-5-2': { input: 8, output: 40, cacheRead: 0.2 },
}

const args = process.argv.slice(2)
const flag = (name) => {
  const i = args.indexOf(name)
  return i === -1 ? undefined : args.splice(i, 2)[1]
}
const projectDir =
  flag('--dir') ??
  join(homedir(), '.claude', 'projects', process.cwd().replace(/[^a-zA-Z0-9]/g, '-'))
const all = args.includes('--all')
const sessionFiles = readdirSync(projectDir)
  .filter((f) => f.endsWith('.jsonl'))
  .map((f) => f.replace(/\.jsonl$/, ''))

const read = (file) =>
  readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
const time = (entry) => Date.parse(entry.timestamp)
const messages = (entries) =>
  entries.filter((e) => (e.type === 'user' || e.type === 'assistant') && e.timestamp)

/** Runs of activity, split wherever the transcript goes quiet for longer than IDLE_MS. */
function segments(entries) {
  const out = []
  for (const e of entries) {
    const t = time(e)
    const last = out.at(-1)
    if (last && t - last[1] <= IDLE_MS) last[1] = t
    else out.push([t, t])
  }
  return out
}
const length = (spans) => spans.reduce((sum, [a, b]) => sum + b - a, 0)
function union(spans) {
  const out = []
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    const last = out.at(-1)
    if (last && a <= last[1]) last[1] = Math.max(last[1], b)
    else out.push([a, b])
  }
  return out
}
const overlap = ([a, b], spans) =>
  spans.reduce((sum, [c, d]) => sum + Math.max(0, Math.min(b, d) - Math.max(a, c)), 0)

/** One API reply per message id: each content block is its own entry, repeating the reply's usage. */
const replies = (entries) => {
  const byId = new Map()
  for (const e of entries) {
    const m = e.type === 'assistant' && e.message
    if (m?.usage && m.model !== '<synthetic>') byId.set(m.id ?? e.uuid, m)
  }
  return [...byId.values()]
}
const shortModel = (model) => model.replace(/^claude-/, '')

// The model that wrote most replies; the meta file's model is the requested one, not the one used.
const modelOf = (entries) => {
  const counts = new Map()
  for (const { model } of replies(entries)) counts.set(model, (counts.get(model) ?? 0) + 1)
  return shortModel([...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '')
}

const empty = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 })
const unpriced = new Set()
function usageOf(entries) {
  const t = empty()
  for (const { model, usage: u } of replies(entries)) {
    const write = u.cache_creation_input_tokens ?? 0
    const write1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0
    t.input += u.input_tokens
    t.output += u.output_tokens
    t.cacheRead += u.cache_read_input_tokens ?? 0
    t.cacheWrite += write
    const p = PRICES[shortModel(model)]
    if (!p) unpriced.add(model)
    else
      t.cost +=
        (u.input_tokens * p.input +
          u.output_tokens * p.output +
          (u.cache_read_input_tokens ?? 0) * p.cacheRead +
          (write - write1h) * p.input * 1.25 +
          write1h * p.input * 2) /
        1e6
  }
  return t
}
const add = (a, b) => ({
  input: a.input + b.input,
  output: a.output + b.output,
  cacheRead: a.cacheRead + b.cacheRead,
  cacheWrite: a.cacheWrite + b.cacheWrite,
  cost: a.cost + b.cost,
})

// A Machinist step's system prompt says what it is: "Your step is the whole change", "... to review ...".
const STEPS = {
  implement: /^Your step is the whole change/m,
  review: /^Your step is to review/m,
  revise: /^Your step is to address the review/m,
  publish: /^Your step is to open the pull request/m,
  'merge gate': /^Your step is to judge whether/m,
}
const stepOf = (entries) => {
  const prompt = entries.find((e) => e.attachment?.type === 'prompt_snapshot')?.attachment
  const text = [prompt?.systemPrompt ?? ''].flat().join('\n')
  return Object.entries(STEPS).find(([, re]) => re.test(text))?.[0]
}

function loadSession(id) {
  const entries = read(join(projectDir, `${id}.jsonl`))
  const main = messages(entries).filter((e) => !e.isSidechain)
  const subDir = join(projectDir, id, 'subagents')
  const agents = existsSync(subDir)
    ? readdirSync(subDir)
        .filter((f) => f.endsWith('.jsonl'))
        .map((f) => {
          const metaFile = join(subDir, f.replace(/\.jsonl$/, '.meta.json'))
          const meta = existsSync(metaFile) ? JSON.parse(readFileSync(metaFile, 'utf8')) : {}
          const entries = messages(read(join(subDir, f)))
          return {
            meta,
            model: modelOf(entries),
            spans: segments(entries),
            usage: usageOf(entries),
          }
        })
        .filter((a) => a.spans.length)
        .sort((a, b) => a.spans[0][0] - b.spans[0][0])
    : []
  return {
    id,
    step: stepOf(entries),
    main,
    model: modelOf(main),
    spans: segments(main),
    usage: usageOf(main),
    agents,
  }
}

const minutes = (ms) => `${(ms / 60_000).toFixed(1)} min`
const tokens = (n) =>
  n < 1000 ? `${n}` : n < 999_500 ? `${Math.round(n / 1000)}k` : `${(n / 1e6).toFixed(1)}M`
const dollars = (n) => `$${n.toFixed(2)}`

const header = () =>
  console.log(
    '| Who | Task | Model | Active | Input | Output | Cache read | Cache write | Cost |\n' +
      '|---|---|---|---|---|---|---|---|---|',
  )
const row = (who, task, model, ms, u) =>
  console.log(
    `| ${who} | ${task} | ${model} | ${minutes(ms)} | ${tokens(u.input)} | ${tokens(u.output)} | ` +
      `${tokens(u.cacheRead)} | ${tokens(u.cacheWrite)} | ${dollars(u.cost)} |`,
  )
const agentRow = (who, { meta, model: used, spans, usage }) =>
  row(
    who,
    meta.description ?? '',
    [used, meta.effort].filter(Boolean).join(' '),
    length(spans),
    usage,
  )
const sessionTotal = (s) => s.agents.reduce((sum, a) => add(sum, a.usage), s.usage)

if (all) {
  const sessions = sessionFiles
    .map(loadSession)
    .filter((s) => s.main.length)
    .sort((a, b) => time(a.main[0]) - time(b.main[0]))
  if (!sessions.length) {
    console.error(`No session in ${projectDir}`)
    process.exit(1)
  }
  header()
  let active = 0
  let total = empty()
  for (const s of sessions) {
    row(s.step ?? 'session', s.id.split('-')[0], s.model, length(s.spans), s.usage)
    for (const a of s.agents) agentRow(`↳ ${a.meta.agentType ?? '?'}`, a)
    active += length(union([...s.spans, ...s.agents.flatMap((a) => a.spans)]))
    total = add(total, sessionTotal(s))
  }
  row('**Total**', `${sessions.length} sessions`, '', active, total)
} else {
  const sessionId =
    args[0] ??
    [...sessionFiles].sort(
      (a, b) =>
        statSync(join(projectDir, `${b}.jsonl`)).mtimeMs -
        statSync(join(projectDir, `${a}.jsonl`)).mtimeMs,
    )[0]
  if (!sessionId) {
    console.error(`No session in ${projectDir}`)
    process.exit(1)
  }
  const s = loadSession(sessionId)
  const agentSpans = union(s.agents.flatMap((a) => a.spans))

  // A user entry with no tool result is a prompt from the person; the gap before it is waiting on them.
  const isPrompt = (e) =>
    e.type === 'user' &&
    !e.toolUseResult &&
    !e.isMeta &&
    !JSON.stringify(e.message?.content ?? '').startsWith('"<task-notification')
  let waiting = 0
  let orchestrator = 0
  let idle = 0
  for (let i = 1; i < s.main.length; i++) {
    const gap = [time(s.main[i - 1]), time(s.main[i])]
    const span = gap[1] - gap[0]
    if (isPrompt(s.main[i])) waiting += span
    else {
      const alone = span - overlap(gap, agentSpans)
      if (alone > IDLE_MS) idle += alone
      else orchestrator += alone
    }
  }
  const total = time(s.main.at(-1)) - time(s.main[0])

  header()
  row('orchestrator', 'talking, deciding, reading diffs', s.model, orchestrator, s.usage)
  for (const a of s.agents) agentRow(a.meta.agentType ?? '?', a)
  row(
    '**Total**',
    `subagent runs: ${s.agents.length}`,
    '',
    orchestrator + length(agentSpans),
    sessionTotal(s),
  )
  console.log(
    `\n${minutes(total)} from first to last message (session ${sessionId}): orchestrator alone ` +
      `${minutes(orchestrator)}, subagents running ${minutes(length(agentSpans))} wall-clock, ` +
      `waiting on you ${minutes(waiting)}` +
      (idle ? `, idle ${minutes(idle)}` : '') +
      '.',
  )
}
if (unpriced.size) console.log(`\nNo price for ${[...unpriced].join(', ')}: its cost counts as $0.`)
