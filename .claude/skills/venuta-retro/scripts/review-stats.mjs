#!/usr/bin/env node
// Counts which review rules keep recurring, from the log merge-findings.mjs appends.
// Usage: node .claude/skills/venuta-retro/scripts/review-stats.mjs [minCount=2]
import { existsSync, readFileSync } from 'node:fs'

const LOG = '.claude/tmp/review-log.jsonl'
const minCount = Number(process.argv[2] ?? 2)

if (!existsSync(LOG)) {
  console.log('No review log yet.')
  process.exit(0)
}

const entries = readFileSync(LOG, 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line))

const byRule = new Map()
for (const e of entries) {
  const key = e.rule.trim().toLowerCase()
  const stat = byRule.get(key) ?? {
    rule: e.rule.trim(),
    count: 0,
    branches: new Set(),
    worst: 'P3',
  }
  stat.count += 1
  stat.branches.add(e.branch)
  if (e.severity < stat.worst) stat.worst = e.severity
  byRule.set(key, stat)
}

const recurring = [...byRule.values()]
  .filter((s) => s.count >= minCount)
  .sort((a, b) => b.count - a.count || a.worst.localeCompare(b.worst))

console.log(`${entries.length} findings logged, ${byRule.size} distinct rules.`)
if (recurring.length === 0) {
  console.log(`No rule flagged ${minCount}+ times.`)
  process.exit(0)
}
console.log(`\nRules flagged ${minCount}+ times:`)
for (const s of recurring) {
  console.log(`- ${s.count}× (worst ${s.worst}, ${s.branches.size} branches): ${s.rule}`)
}
