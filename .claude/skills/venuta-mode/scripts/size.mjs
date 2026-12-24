#!/usr/bin/env node
// Measures the current change against a base ref and prints its size (S/M/L) and risks.
// Usage: node .claude/skills/venuta-mode/scripts/size.mjs [base=main]
// Counts committed, staged, unstaged and untracked changes. Rules: ../gates.md "Size and risk".
import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync, readlinkSync } from 'node:fs'

const base = process.argv[2] ?? 'main'
const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })

// `git diff` names files from the repo root, but looks paths up from the current folder.
process.chdir(git('rev-parse', '--show-toplevel').trim())

const IGNORED = [/(^|\/)pnpm-lock\.yaml$/, /\/drizzle\/meta\//, /routeTree\.gen\.ts$/]
const RISK_PATHS = [
  ['migration/schema', /^packages\/db\/(drizzle\/|src\/(schema\/|.+\/(tables|auth\.schema)\.ts$))/],
  ['auth', /^apps\/web\/src\/(auth\/|routes\/api\/auth\/)/],
  ['payments', /payment|stripe|billing|checkout|payout/i],
  ['tenancy', /^packages\/db\/src\/.+\.repository\.ts$/],
  ['ci', /^\.github\//],
]

const mergeBase = git('merge-base', base, 'HEAD').trim()
const changes = new Map()

for (const row of git('diff', '--numstat', mergeBase).split('\n').filter(Boolean)) {
  const [added, removed, file] = row.split('\t')
  changes.set(file, (Number(added) || 0) + (Number(removed) || 0))
}
const untracked = git('ls-files', '--others', '--exclude-standard').split('\n').filter(Boolean)
const untrackedLines = (file) =>
  lstatSync(file).isSymbolicLink() ? [readlinkSync(file)] : readFileSync(file, 'utf8').split('\n')
for (const file of untracked) {
  changes.set(file, untrackedLines(file).length)
}

const counted = [...changes].filter(([file]) => !IGNORED.some((re) => re.test(file)))
const files = counted.length
const lines = counted.reduce((sum, [, n]) => sum + n, 0)

const risks = new Set()
for (const [file] of counted) {
  for (const [name, re] of RISK_PATHS) if (re.test(file)) risks.add(name)
}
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
if (lines > 400) size = 'L'
else if (files <= 2 && lines <= 100) size = 'S'
if (docsOnly && !risks.has('ci')) size = 'docs'

console.log(`size: ${size}`)
console.log(`base: ${base} (${mergeBase.slice(0, 7)})`)
console.log(`files: ${files}, lines: ${lines}`)
console.log(`risks: ${risks.size ? [...risks].join(', ') : 'none'}`)

// Comment share of added production lines; gates.md caps it.
const PROD = /\.(ts|tsx|js|mjs)$/
const NOT_PROD = /(\.test\.|\/e2e\/|\/testing\/|^\.claude\/)/
let added = 0
let comments = 0
for (const [file] of counted) {
  if (!PROD.test(file) || NOT_PROD.test(file)) continue
  const lines = untracked.includes(file)
    ? untrackedLines(file)
    : git('diff', '-U0', mergeBase, '--', file)
        .split('\n')
        .filter((l) => l.startsWith('+') && !l.startsWith('+++ '))
        .map((l) => l.slice(1))
  for (const line of lines) {
    if (!line.trim()) continue
    added++
    if (/^\s*(\/\/|\/\*|\*)/.test(line)) comments++
  }
}
const share = added ? Math.round((comments / added) * 100) : 0
// Below this, one necessary comment already tops 8%.
const enough = added >= 30
console.log(
  `comments: ${comments} of ${added} added prod lines (${share}%)${enough && share > 8 ? ' - over 8%, trim' : ''}`,
)
