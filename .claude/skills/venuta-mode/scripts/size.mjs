#!/usr/bin/env node
// Measures the current change against a base ref and prints the gate size (S/M/L).
// Usage: node .claude/skills/venuta-mode/scripts/size.mjs [base=main]
// Counts committed, staged, unstaged and untracked changes. Rules: ../gates.md "Size".
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const base = process.argv[2] ?? 'main'
const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })

const IGNORED = [/(^|\/)pnpm-lock\.yaml$/, /\/drizzle\/meta\//, /routeTree\.gen\.ts$/]
const RISK_PATHS = [
  ['migration/schema', /^packages\/db\/(drizzle|src\/schema)\//],
  ['auth', /auth/i],
  ['payments', /payment|stripe|billing|checkout|payout/i],
  ['ci', /^\.github\//],
]
const TENANCY = /\b(org_id|orgId)\b/

const mergeBase = git('merge-base', base, 'HEAD').trim()
const changes = new Map()

for (const row of git('diff', '--numstat', mergeBase).split('\n').filter(Boolean)) {
  const [added, removed, file] = row.split('\t')
  changes.set(file, (Number(added) || 0) + (Number(removed) || 0))
}
const untracked = git('ls-files', '--others', '--exclude-standard').split('\n').filter(Boolean)
for (const file of untracked) {
  changes.set(file, readFileSync(file, 'utf8').split('\n').length)
}

const counted = [...changes].filter(([file]) => !IGNORED.some((re) => re.test(file)))
const files = counted.length
const lines = counted.reduce((sum, [, n]) => sum + n, 0)

const risks = new Set()
for (const [file] of counted) {
  for (const [name, re] of RISK_PATHS) if (re.test(file)) risks.add(name)
}
const CODE = ['*.ts', '*.tsx', '*.sql']
const diffLines = git('diff', '-U0', mergeBase, '--', ...CODE).split('\n')
const touchesTenancy =
  diffLines.some((l) => /^[+-][^+-]/.test(l) && TENANCY.test(l)) ||
  untracked
    .filter((f) => /\.(tsx?|sql)$/.test(f))
    .some((f) => TENANCY.test(readFileSync(f, 'utf8')))
if (touchesTenancy) risks.add('tenancy')

// Docs: only Markdown, or code changes that touch nothing but comments.
const COMMENT = /^[+-]\s*(\/\/|\/\*|\*|$)/
const docsOnly =
  counted.length > 0 &&
  counted.every(([file]) => {
    if (file.endsWith('.md')) return true
    if (untracked.includes(file) || !changes.has(file)) return false
    return git('diff', '-U0', mergeBase, '--', file)
      .split('\n')
      .filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---) /.test(l))
      .every((l) => COMMENT.test(l))
  })

let size = 'M'
if (risks.size > 0 || files > 10 || lines > 400) size = 'L'
else if (files <= 2 && lines <= 100) size = 'S'
if (docsOnly && !risks.has('ci')) size = 'docs'

console.log(`size: ${size}`)
console.log(`base: ${base} (${mergeBase.slice(0, 7)})`)
console.log(`files: ${files}, lines: ${lines}`)
console.log(`risks: ${risks.size ? [...risks].join(', ') : 'none'}`)
