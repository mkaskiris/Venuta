#!/usr/bin/env node
// Fails when a Playwright spec takes no screenshots, so every user journey can be shown to the
// person who reviews it (`shot()` from apps/web/e2e/shots.ts, which `layoutShots()` calls too), or
// when one reloads without waiting for React, which loses the clicks and typing that follow.
// Usage: node .claude/skills/venuta-mode/scripts/e2e-shots.mjs   (exit 1 on either)
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = 'apps/web/e2e'
const specs = readdirSync(dir)
  .filter((f) => f.endsWith('.spec.ts'))
  .map((f) => ({ path: `${dir}/${f}`, code: readFileSync(join(dir, f), 'utf8') }))

const rules = [
  {
    broken: ({ code }) => !/\b(shot|layoutShots)\(/.test(code),
    message: `these specs take no screenshots; add shot('<step>') calls (${dir}/shots.ts):`,
  },
  {
    broken: ({ code }) => /\.reload\(/.test(code),
    message: `these specs call reload(); use reloadHydrated(page) (${dir}/session.ts):`,
  },
]

for (const { broken, message } of rules) {
  const found = specs.filter(broken)
  if (!found.length) continue
  console.error(`e2e-shots: ${message}`)
  for (const { path } of found) console.error(`  ${path}`)
  process.exitCode = 1
}
if (!process.exitCode)
  console.log('e2e-shots: every spec takes screenshots and waits after a reload')
