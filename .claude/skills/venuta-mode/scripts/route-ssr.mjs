#!/usr/bin/env node
// Fails when a page route doesn't choose `ssr`, so server rendering is a decision per page
// rather than the router's default. API routes (routes/api/) and __root.tsx are not pages.
// Also fails when `x.tsx` sits beside an `x/` folder without an <Outlet>: the router makes it
// the children's parent, so their pages never render and nothing errors.
// Usage: node .claude/skills/venuta-mode/scripts/route-ssr.mjs   (exit 1 on either)
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, sep } from 'node:path'

// The route's options: `createFileRoute('/x')({ ... })` on one line, or up to a `})` at column 0.
const options = /createFileRoute\([^)]*\)\(\{(?:.*\}\)$|[\s\S]*?\n\}\))/m
const choosesSsr = (source) => /\bssr:/.test(source.match(options)?.[0] ?? '')

const dir = 'apps/web/src/routes'
const pages = readdirSync(dir, { recursive: true, encoding: 'utf8' })
  .map((f) => f.split(sep).join('/'))
  .filter((f) => f.endsWith('.tsx') && f !== '__root.tsx' && !f.startsWith('api/'))
  .map((f) => ({ f, source: readFileSync(join(dir, f), 'utf8') }))

const missing = pages.filter(({ source }) => !choosesSsr(source))
const hidden = pages.filter(
  ({ f, source }) => existsSync(join(dir, f.slice(0, -'.tsx'.length))) && !/<Outlet\b/.test(source),
)

if (missing.length) {
  console.error(
    `route-ssr: these pages don't choose \`ssr\`. Ask "is there any point in server rendering it?"
  Yes for public, shareable pages (first paint, link previews, SEO): ssr: true.
  No for signed-in or form pages: ssr: 'data-only'.`,
  )
  for (const { f } of missing) console.error(`  ${dir}/${f}`)
}
if (hidden.length) {
  console.error(
    'route-ssr: these routes have a child folder but no <Outlet>, so the children never render. Move the page to <folder>/index.tsx, or render an <Outlet>:',
  )
  for (const { f } of hidden) console.error(`  ${dir}/${f}`)
}
if (missing.length || hidden.length) process.exit(1)
console.log('route-ssr: every page chooses ssr, and every parent route renders its children')
