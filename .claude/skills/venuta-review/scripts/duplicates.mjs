#!/usr/bin/env node
// Lists copy-pasted blocks (jscpd) in production code, for a reviewer to judge: a clone of one
// rule or query should share a seam; look-alike markup often shouldn't.
// Usage: node .claude/skills/venuta-review/scripts/duplicates.mjs [fixed point]
//   With a fixed point, only clones that touch a file changed since its merge-base.
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { relative } from 'node:path'

// jscpd 4's ESM build fails to resolve its own `colors/safe` import; its CommonJS build works.
const { detectClones } = createRequire(import.meta.url)('jscpd')

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()

// The paths below, and the ones `git diff` prints, start at the repo root.
process.chdir(git('rev-parse', '--show-toplevel'))

const base = process.argv[2]
const changed = base
  ? new Set(git('diff', '--name-only', git('merge-base', base, 'HEAD')).split('\n'))
  : null

const clones = await detectClones({
  path: ['apps/web/src', 'packages/core/src', 'packages/db/src', 'packages/adapters/src'],
  ignore: ['**/*.test.ts', '**/*.test.tsx', '**/testing/**', '**/*.gen.ts'],
  minLines: 8,
  gitignore: true,
  silent: true,
})

const path = (d) => relative('.', d.sourceId).replaceAll('\\', '/')
const at = (d) => `${path(d)}:${d.start.line}-${d.end.line}`
const touched = clones.filter(
  (c) => !changed || changed.has(path(c.duplicationA)) || changed.has(path(c.duplicationB)),
)

console.log(touched.length ? `${touched.length} duplicated blocks:` : 'No duplicated blocks.')
for (const c of touched) console.log(`- ${at(c.duplicationA)} = ${at(c.duplicationB)}`)
