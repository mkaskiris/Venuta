#!/usr/bin/env node
// Counts which review rules keep recurring: the `[rule: …]` tags in recent PR bodies and comments,
// which T3 reviews (merge-findings.mjs) and factory reviews (.machinist/review.md) both write.
// Usage: node .claude/skills/venuta-retro/scripts/review-stats.mjs [minPRs=2] [lastPRs=50]
import { execFileSync } from 'node:child_process'

const minPrs = Number(process.argv[2] ?? 2)
const limit = process.argv[3] ?? '50'

const prs = JSON.parse(
  execFileSync(
    'gh',
    ['pr', 'list', '--state', 'all', '--limit', limit, '--json', 'number,body,comments'],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  ),
)

const byRule = new Map()
for (const pr of prs) {
  const text = [pr.body, ...pr.comments.map((c) => c.body)].join('\n')
  for (const [, rule] of text.matchAll(/\[rule: ([^\]\n]+)\]/g)) {
    const key = rule.trim().toLowerCase()
    const stat = byRule.get(key) ?? { rule: rule.trim(), prs: new Set() }
    stat.prs.add(pr.number)
    byRule.set(key, stat)
  }
}

const recurring = [...byRule.values()]
  .filter((s) => s.prs.size >= minPrs)
  .sort((a, b) => b.prs.size - a.prs.size)

console.log(`${prs.length} PRs read, ${byRule.size} distinct rules tagged.`)
if (recurring.length === 0) {
  console.log(`No rule tagged on ${minPrs}+ PRs.`)
  process.exit(0)
}
console.log(`\nRules tagged on ${minPrs}+ PRs:`)
for (const s of recurring) {
  console.log(`- ${s.prs.size} PRs (#${[...s.prs].join(', #')}): ${s.rule}`)
}
