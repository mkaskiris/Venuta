#!/usr/bin/env node
// Finds dangling doc pointers in tracked files: Markdown links to missing files or anchors,
// backticked repo paths that don't exist, and `FILE.md` "Heading" references to missing headings.
// Usage: node .claude/skills/venuta-mode/scripts/doc-links.mjs   (exit 1 on any dangling pointer)
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'

const TEXT = /\.(md|mjs|cjs|js|ts|tsx|json|jsonc|ya?ml)$/
const SKIP = /(^|\/)(node_modules|\.scratch|drizzle\/meta)\/|pnpm-lock\.yaml$|routeTree\.gen\.ts$/
const SELF = '.claude/skills/venuta-mode/scripts/doc-links.mjs' // its comments show example pointers
const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' })
  .split('\n')
  .filter((f) => f && f !== SELF && TEXT.test(f) && !SKIP.test(f) && existsSync(f))

const slug = (s) =>
  s
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s/g, '-')
const headingCache = new Map()
const headings = (file) => {
  if (!headingCache.has(file)) {
    const text = readFileSync(file, 'utf8')
    const titles = [...text.matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)].map((m) =>
      m[1].replace(/[*_`]/g, ''),
    )
    headingCache.set(file, titles)
  }
  return headingCache.get(file)
}
// Resolve a referenced path relative to the referencing file, then the repo root.
const resolve = (from, ref) =>
  [normalize(join(dirname(from), ref)), normalize(ref)]
    .map((p) => p.replace(/\\/g, '/'))
    .find((p) => existsSync(p))

// A gitignored path (`apps/web/.env.local`) is a real pointer that a fresh checkout lacks.
const ignored = (p) => {
  try {
    execFileSync('git', ['check-ignore', '-q', p])
    return true
  } catch {
    return false
  }
}

const problems = []
const report = (file, text, index, msg) => {
  const line = text.slice(0, index).split('\n').length
  problems.push(`${file}:${line}  ${msg}`)
}

for (const file of files) {
  const raw = readFileSync(file, 'utf8')
  // Fenced blocks in Markdown are templates and examples; blank them, keeping line numbers.
  const text = file.endsWith('.md')
    ? raw.replace(/^```[\s\S]*?^```/gm, (block) => block.replace(/[^\n]/g, ''))
    : raw

  if (file.endsWith('.md')) {
    for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const [target, anchor] = m[1].split('#')
      if (/^[a-z]+:/i.test(target)) continue
      const path = target ? resolve(file, decodeURI(target)) : file
      if (!path) report(file, text, m.index, `link to missing file: ${target}`)
      else if (anchor && path.endsWith('.md') && !headings(path).some((h) => slug(h) === anchor))
        report(file, text, m.index, `link to missing heading: ${m[1]}`)
    }
  }

  // `some/path.ext` — only paths with a directory and an extension, no globs or placeholders.
  for (const m of text.matchAll(/`(\.?[\w.-]+\/[\w./-]+\.[a-z]{1,5})`/g)) {
    if (
      /[*<>{}]|N{3,}|X{3,}/.test(m[1]) ||
      !/^(\.claude|\.github|apps|packages|docs|scripts)\//.test(m[1])
    )
      continue
    if (!resolve(file, m[1]) && !ignored(m[1])) report(file, text, m.index, `missing path: ${m[1]}`)
  }

  // CLAUDE.md "Heading", `docs/STACK.md`, "Heading", docs/STACK.md's "Heading"
  for (const m of text.matchAll(/([\w./-]+\.md)`?(?:'s)?,?\s+\(?"([^"\n]{2,80})"/g)) {
    const path = resolve(file, m[1])
    if (!path) report(file, text, m.index, `missing file: ${m[1]}`)
    else if (!headings(path).some((h) => h.toLowerCase().startsWith(m[2].toLowerCase())))
      report(file, text, m.index, `missing heading in ${m[1]}: "${m[2]}"`)
  }
}

if (problems.length) {
  console.error(`Dangling doc pointers (${problems.length}):\n${problems.join('\n')}`)
  process.exit(1)
}
console.log(`doc-links: ${files.length} files, no dangling pointers`)
