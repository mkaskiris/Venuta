#!/usr/bin/env node
// Fails when an ADR's Status line lacks a date, so a reader can tell how old a decision is.
// Format: `Status: accepted 2026-11-15 (VEN-12) · amended 2026-11-27 (VEN-56)`.
// Usage: node .claude/skills/venuta-mode/scripts/adr-status.mjs   (exit 1 on an undated ADR)
import { readdirSync, readFileSync } from 'node:fs'

const date = String.raw`\d{4}-\d{2}-\d{2}`
const ticket = String.raw`( \([^)]+\))?`
const status = new RegExp(
  String.raw`^Status: (proposed|accepted|superseded|deprecated) ${date}${ticket}( · (amended|superseded) ${date}${ticket})*\r?$`,
  'm',
)

const dir = 'docs/adr'
const undated = readdirSync(dir)
  .filter((f) => /^\d{4}-.+\.md$/.test(f))
  .filter((f) => !status.test(readFileSync(`${dir}/${f}`, 'utf8')))

if (undated.length > 0) {
  console.error(`adr-status: no dated Status line (see this script's header for the format):`)
  for (const f of undated) console.error(`  ${dir}/${f}`)
  process.exit(1)
}
console.log('adr-status: every ADR has a dated Status line')
