#!/usr/bin/env node
// Time and tokens per agent in a Claude Code session, from its transcript.
// Usage: node .claude/skills/venuta-retro/scripts/thread-stats.mjs [session id, default the newest]
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

// A gap longer than this with nothing running is idle (a rate limit, a break), not work.
const IDLE_MS = 5 * 60_000

const projectDir = join(
  homedir(),
  '.claude',
  'projects',
  process.cwd().replace(/[^a-zA-Z0-9]/g, '-'),
)
const sessionId =
  process.argv[2] ??
  readdirSync(projectDir)
    .filter((f) => f.endsWith('.jsonl'))
    .sort(
      (a, b) => statSync(join(projectDir, b)).mtimeMs - statSync(join(projectDir, a)).mtimeMs,
    )[0]
    ?.replace(/\.jsonl$/, '')
if (!sessionId) {
  console.error(`No session in ${projectDir}`)
  process.exit(1)
}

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

// The model that wrote most replies; the meta file's model is the requested one, not the one used.
const modelOf = (entries) => {
  const counts = new Map()
  for (const e of entries) {
    const m = e.type === 'assistant' && e.message?.model
    if (m && m !== '<synthetic>') counts.set(m, (counts.get(m) ?? 0) + 1)
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0].replace(/^claude-/, '') ?? ''
}

const usageOf = (entries) => {
  const replies = entries.filter((e) => e.type === 'assistant' && e.message?.usage)
  const last = replies.at(-1)?.message.usage
  return {
    output: replies.reduce((sum, e) => sum + e.message.usage.output_tokens, 0),
    context: last
      ? last.input_tokens + last.cache_read_input_tokens + last.cache_creation_input_tokens
      : 0,
  }
}

const minutes = (ms) => `${(ms / 60_000).toFixed(1)} min`
const k = (n) => `${Math.round(n / 1000)}k`

const subDir = join(projectDir, sessionId, 'subagents')
const agents = existsSync(subDir)
  ? readdirSync(subDir)
      .filter((f) => f.endsWith('.jsonl'))
      .map((f) => {
        const metaFile = join(subDir, f.replace(/\.jsonl$/, '.meta.json'))
        const meta = existsSync(metaFile) ? JSON.parse(readFileSync(metaFile, 'utf8')) : {}
        const entries = messages(read(join(subDir, f)))
        return { meta, model: modelOf(entries), spans: segments(entries), usage: usageOf(entries) }
      })
      .filter((a) => a.spans.length)
      .sort((a, b) => a.spans[0][0] - b.spans[0][0])
  : []
const agentSpans = union(agents.flatMap((a) => a.spans))

// A user entry with no tool result is a prompt from the person; the gap before it is waiting on them.
const isPrompt = (e) =>
  e.type === 'user' &&
  !e.toolUseResult &&
  !e.isMeta &&
  !JSON.stringify(e.message?.content ?? '').startsWith('"<task-notification')
const main = messages(read(join(projectDir, `${sessionId}.jsonl`))).filter((e) => !e.isSidechain)
let waiting = 0
let orchestrator = 0
let idle = 0
for (let i = 1; i < main.length; i++) {
  const gap = [time(main[i - 1]), time(main[i])]
  const span = gap[1] - gap[0]
  if (isPrompt(main[i])) waiting += span
  else {
    const alone = span - overlap(gap, agentSpans)
    if (alone > IDLE_MS) idle += alone
    else orchestrator += alone
  }
}
const total = time(main.at(-1)) - time(main[0])
const mainUsage = usageOf(main)

console.log(`## Thread stats (${sessionId})\n`)
console.log(
  `${minutes(total)} from first to last message: orchestrator alone ${minutes(orchestrator)}, ` +
    `subagents running ${minutes(length(agentSpans))}, waiting on you ${minutes(waiting)}` +
    (idle ? `, idle ${minutes(idle)}` : '') +
    '.\n',
)
console.log('| Who | Task | Model | Active | Output tokens | Final context |')
console.log('|---|---|---|---|---|---|')
console.log(
  `| orchestrator | talking, deciding, reading diffs | ${modelOf(main)} | ${minutes(orchestrator)} | ${k(mainUsage.output)} | ${k(mainUsage.context)} |`,
)
for (const { meta, model: used, spans, usage } of agents) {
  const model = [used, meta.effort].filter(Boolean).join(' ')
  console.log(
    `| ${meta.agentType ?? '?'} | ${meta.description ?? ''} | ${model} | ${minutes(length(spans))} | ${k(usage.output)} | ${k(usage.context)} |`,
  )
}
const out = agents.reduce((sum, a) => sum + a.usage.output, 0)
console.log(
  `\nSubagents: ${agents.length} runs, ${minutes(agents.reduce((s, a) => s + length(a.spans), 0))} summed ` +
    `(${minutes(length(agentSpans))} wall-clock), ${k(out)} output tokens.`,
)
