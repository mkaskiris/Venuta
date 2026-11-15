#!/usr/bin/env node
// Fails when a Playwright spec takes no screenshots, so every user journey can show
// evidence in its PR (pr-screenshots.mjs records the `shot()` calls from apps/web/e2e/shots.ts).
// Usage: node .claude/skills/venuta-mode/scripts/e2e-shots.mjs   (exit 1 on a spec without shots)
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = 'apps/web/e2e'
const missing = readdirSync(dir)
  .filter((f) => f.endsWith('.spec.ts'))
  .filter((f) => !/\bshot\(/.test(readFileSync(join(dir, f), 'utf8')))

if (missing.length) {
  console.error(
    `e2e-shots: these specs take no screenshots; add shot('<step>') calls (${dir}/shots.ts):`,
  )
  for (const f of missing) console.error(`  ${dir}/${f}`)
  process.exit(1)
}
console.log('e2e-shots: every spec takes screenshots')
