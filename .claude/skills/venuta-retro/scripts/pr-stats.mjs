#!/usr/bin/env node
// Lines a branch adds and removes, by kind: production code, tests, comments, docs.
// Usage: node .claude/skills/venuta-retro/scripts/pr-stats.mjs [base, default origin/main] [head, default HEAD]
import { execFileSync } from 'node:child_process'

const base = process.argv[2] ?? 'origin/main'
const head = process.argv[3] ?? 'HEAD'
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 << 20 })

const kindOf = (path) => {
  if (/(^|\/)(pnpm-lock\.yaml|routeTree\.gen\.ts)$|\/drizzle\/meta\//.test(path)) return 'generated'
  if (/\/drizzle\/.*\.sql$/.test(path)) return 'migration'
  if (/^\.claude\//.test(path)) return 'agent setup'
  if (/\.md$/.test(path)) return 'docs'
  if (/\/messages\/[^/]+\.json$/.test(path)) return 'translations'
  if (/\.(test|spec)\.[cm]?[jt]sx?$|\/e2e\/|\/testing\//.test(path)) return 'test'
  return 'prod'
}
const isCode = (kind) => kind === 'prod' || kind === 'test'
const isComment = (line) => /^(\/\/|\/\*|\*|\{\s*\/\*)/.test(line.trim())

const rows = new Map()
const row = (kind) => {
  if (!rows.has(kind)) rows.set(kind, { files: new Set(), added: 0, removed: 0, comments: 0 })
  return rows.get(kind)
}

let file = ''
for (const line of git('diff', '-U0', '--no-color', '--no-renames', `${base}...${head}`).split(
  '\n',
)) {
  if (line.startsWith('+++ ')) {
    // A deleted file's +++ is /dev/null: keep the path from its --- line.
    if (line !== '+++ /dev/null') file = line.replace(/^\+\+\+ (b\/)?/, '')
    continue
  }
  if (line.startsWith('--- ')) {
    if (line !== '--- /dev/null') file = line.replace(/^--- (a\/)?/, '')
    continue
  }
  if (!/^[+-]/.test(line) || !file) continue
  const kind = kindOf(file)
  const r = row(kind)
  r.files.add(file)
  const text = line.slice(1)
  if (!text.trim()) continue
  if (line[0] === '+') {
    r.added++
    if (isCode(kind) && isComment(text)) r.comments++
  } else r.removed++
}

const order = ['prod', 'test', 'translations', 'migration', 'docs', 'agent setup', 'generated']
console.log(`## PR stats (${base}...${head}, blank lines not counted)\n`)
console.log('| Kind | Files | Added | Removed | of which comments |')
console.log('|---|---|---|---|---|')
for (const kind of order.filter((k) => rows.has(k))) {
  const r = rows.get(kind)
  console.log(
    `| ${kind} | ${r.files.size} | +${r.added} | −${r.removed} | ${isCode(kind) ? `+${r.comments}` : ''} |`,
  )
}
const prod = rows.get('prod')
const test = rows.get('test')
// Gates call a change L above 400 lines; tests and translations don't count toward a split.
const sliceLines = (prod?.added ?? 0) + (rows.get('migration')?.added ?? 0)
if (sliceLines > 400) {
  console.log(
    `\n${sliceLines} production and migration lines added: could this have been two slices?`,
  )
}
if (prod?.added && test?.added) {
  console.log(`\nTest lines per production line added: ${(test.added / prod.added).toFixed(1)}.`)
}
