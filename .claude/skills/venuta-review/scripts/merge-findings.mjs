#!/usr/bin/env node
// Merges reviewer findings (format: ../findings.md) into one ranked report and a verdict.
// Usage: node .claude/skills/venuta-review/scripts/merge-findings.mjs <axis.json>...
// Also appends the reported findings to .claude/tmp/review-log.jsonl for venuta-retro.
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs'

const LOG = '.claude/tmp/review-log.jsonl'

const SEVERITIES = ['P0', 'P1', 'P2', 'P3']
const KEEP_AT = 75 // confidence needed to report; P0 is kept from 50
const NO_QUOTE_CAP = 50
const AGREEMENT_BONUS = 25

const files = process.argv.slice(2)
if (files.length === 0) {
  console.error('usage: merge-findings.mjs <axis.json>...')
  process.exit(2)
}

const raw = files.flatMap((path) => {
  // Reviewers return a fenced json block; accept the file with or without the fence.
  const text = readFileSync(path, 'utf8').replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '')
  const { axis, findings } = JSON.parse(text)
  return (findings ?? []).map((f) => ({ ...f, axes: [axis] }))
})

for (const f of raw) {
  if (!SEVERITIES.includes(f.severity)) throw new Error(`bad severity in ${JSON.stringify(f)}`)
  if (!f.quote?.trim()) f.confidence = Math.min(f.confidence, NO_QUOTE_CAP)
}

// Deduplicate on file:line. The worst severity wins; agreement across axes raises confidence.
const merged = new Map()
for (const f of raw) {
  const key = `${f.file}:${f.line}`
  const prev = merged.get(key)
  if (!prev) {
    merged.set(key, { ...f, issues: [f.issue] })
    continue
  }
  const worse = SEVERITIES.indexOf(f.severity) < SEVERITIES.indexOf(prev.severity) ? f : prev
  const axes = [...new Set([...prev.axes, ...f.axes])]
  merged.set(key, {
    ...worse,
    axes,
    issues: [...prev.issues, f.issue],
    confidence: Math.max(prev.confidence, f.confidence),
    preExisting: prev.preExisting && f.preExisting,
  })
}
for (const f of merged.values()) {
  if (f.axes.length > 1) f.confidence = Math.min(100, f.confidence + AGREEMENT_BONUS)
}

const all = [...merged.values()]
const kept = all.filter(
  (f) => f.confidence >= KEEP_AT || (f.severity === 'P0' && f.confidence >= NO_QUOTE_CAP),
)
const rank = (a, b) =>
  SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || b.confidence - a.confidence
const fresh = kept.filter((f) => !f.preExisting).sort(rank)
const preExisting = kept.filter((f) => f.preExisting).sort(rank)

const row = (f, i) =>
  `${i + 1}. **${f.severity}** (${f.confidence}, ${f.axes.join('+')}) \`${f.file}:${f.line}\`: ` +
  `${f.issues.join(' / ')}\n   rule: ${f.rule}\n   cause: ${f.cause ?? '(none given)'}\n   fix: ${f.fix}`

const has = (s) => fresh.some((f) => f.severity === s)
const verdict = has('P0') || has('P1') ? 'Not ready' : has('P2') ? 'Ready with fixes' : 'Ready'

console.log('## Findings\n')
console.log(fresh.length ? fresh.map(row).join('\n') : 'None.')
if (preExisting.length) {
  console.log('\n## Pre-existing (not caused by this diff)\n')
  console.log(preExisting.map(row).join('\n'))
}
console.log(`\nDropped below confidence threshold: ${all.length - kept.length}`)
console.log(`\n**Verdict: ${verdict}**`)

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const context = {
  date: new Date().toISOString(),
  branch: git('rev-parse', '--abbrev-ref', 'HEAD'),
  head: git('rev-parse', '--short', 'HEAD'),
  verdict,
}
mkdirSync('.claude/tmp', { recursive: true })
appendFileSync(
  LOG,
  kept
    .map(({ severity, confidence, axes, rule, file, preExisting }) =>
      JSON.stringify({ ...context, severity, confidence, axes, rule, file, preExisting }),
    )
    .join('\n') + (kept.length ? '\n' : ''),
)
