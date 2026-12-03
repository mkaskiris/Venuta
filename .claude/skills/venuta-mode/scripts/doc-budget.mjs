#!/usr/bin/env node
// Fails when the agent process docs (venuta-* skills and agents) outgrow their line budget,
// so a retro that adds a rule also cuts one. Raise the budget only with the user's yes.
// Usage: node .claude/skills/venuta-mode/scripts/doc-budget.mjs
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const budget = 870

const markdown = (dir) =>
  readdirSync(dir, { recursive: true })
    .filter((f) => f.endsWith('.md'))
    .map((f) => join(dir, f))

const files = [
  ...readdirSync('.claude/skills')
    .filter((d) => d.startsWith('venuta-'))
    .flatMap((d) => markdown(join('.claude/skills', d))),
  ...markdown('.claude/agents'),
]
const lines = files.reduce((n, f) => n + readFileSync(f, 'utf8').split('\n').length - 1, 0)

if (lines > budget) {
  console.error(
    `doc-budget: process docs are ${lines} lines, over the budget of ${budget}. Cut before adding.`,
  )
  process.exit(1)
}
console.log(`doc-budget: ${lines} of ${budget} lines`)
