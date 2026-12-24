import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'

// A Git hook exports GIT_DIR, which would point these commands at the real repo.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')))
const run = (cwd, command, ...args) =>
  execFileSync(command, args, { cwd, env, encoding: 'utf8' }).trim()

const REPOSITORY = 'packages/db/src/events/events.repository.ts'
const COMMITTED = { 'README.md': 'old\n', 'apps/web/page.ts': 'old()\n', [REPOSITORY]: 'old()\n' }

function write(root, files) {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), text)
  }
}

const cases = [
  {
    name: 'an edit to code files',
    edits: { [REPOSITORY]: `// why\n${'query()\n'.repeat(149)}` },
    expected: [
      'size: M',
      'files: 1, lines: 151',
      'risks: tenancy',
      'comments: 1 of 150 added prod lines (1%)',
    ],
  },
  {
    name: 'untracked files inside and outside the folder',
    edits: { 'root.ts': 'a()', 'apps/web/new.ts': 'b()', 'packages/core/new.ts': 'c()' },
    expected: [
      'size: M',
      'files: 3, lines: 3',
      'risks: none',
      'comments: 0 of 3 added prod lines (0%)',
    ],
  },
  {
    name: 'an edit to Markdown only',
    edits: { 'README.md': 'new\n' },
    expected: [
      'size: docs',
      'files: 1, lines: 2',
      'risks: none',
      'comments: 0 of 0 added prod lines (0%)',
    ],
  },
]

for (const { name, edits, expected } of cases) {
  test(`${name} measures the same from the repo root and a subfolder`, () => {
    const root = mkdtempSync(join(tmpdir(), 'venuta-size-'))
    try {
      write(root, COMMITTED)
      run(root, 'git', 'init', '--quiet', '--initial-branch=main')
      run(root, 'git', 'add', '.')
      const identity = ['-c', 'user.name=test', '-c', 'user.email=test@example.com']
      run(root, 'git', ...identity, '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'base')
      write(root, edits)
      for (const folder of ['.', 'apps/web']) {
        const report = run(
          join(root, folder),
          process.execPath,
          join(import.meta.dirname, 'size.mjs'),
        )
        const lines = report.split('\n').filter((line) => !line.startsWith('base:'))
        assert.deepEqual(lines, expected, `from ${folder}`)
      }
    } finally {
      rmSync(root, { recursive: true })
    }
  })
}
