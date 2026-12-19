import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

function review(...items) {
  const findings = items.map(([severity, preExisting = false]) => ({
    file: 'event.ts',
    line: 1,
    severity,
    preExisting,
    confidence: 100,
    quote: 'cancel()',
    issue: severity,
  }))
  const dir = mkdtempSync(join(tmpdir(), 'venuta-review-'))
  try {
    const file = join(dir, 'spec.json')
    writeFileSync(file, JSON.stringify({ axis: 'spec', findings }))
    return execFileSync(process.execPath, [join(import.meta.dirname, 'merge-findings.mjs'), file], {
      encoding: 'utf8',
    })
  } finally {
    rmSync(dir, { recursive: true })
  }
}

test('advice stays visible without gating a merge, even beside an old blocker', () => {
  const report = review(['P2'], ['P1', true])
  assert.match(report, /Advisories[\s\S]*P2/)
  assert.match(report, /Verdict: Ready\*\*/)
})

test('new blockers still stop the merge', () => {
  for (const severity of ['P0', 'P1']) {
    assert.match(review(['P2'], [severity]), /Verdict: Not ready/)
  }
})
