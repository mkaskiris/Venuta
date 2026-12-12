import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'venuta-models-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const script = join(dir, 'venuta-setup-models/scripts/set-model.mjs')
  const config = join(dir, 'venuta-mode/models.json')
  mkdirSync(join(dir, 'venuta-setup-models/scripts'), { recursive: true })
  mkdirSync(join(dir, 'venuta-mode'))
  copyFileSync(new URL('./set-model.mjs', import.meta.url), script)
  copyFileSync(new URL('../../venuta-mode/models.json', import.meta.url), config)
  return {
    run: (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' }),
    read: () => JSON.parse(readFileSync(config, 'utf8')),
  }
}

test('interactive assignments use the provider’s effort option and keep review axes separate', (t) => {
  const { run, read } = fixture(t)
  const before = read()
  assert.equal(run('venuta-builder', 'gpt-6.3-astra', 'high').status, 0)
  assert.deepEqual(JSON.parse(run('--target', 'venuta-builder').stdout), {
    providerInstanceId: 'codex',
    model: 'gpt-6.3-astra',
    options: { reasoningEffort: 'high' },
  })
  assert.equal(run('venuta-reviewer-spec', 'opus', 'low').status, 0)
  assert.deepEqual(JSON.parse(run('--target', 'venuta-reviewer-spec').stdout), {
    providerInstanceId: 'claudeAgent',
    model: 'claude-opus-5-5',
    options: { effort: 'low' },
  })
  assert.deepEqual(read()['venuta-reviewer-correctness'], before['venuta-reviewer-correctness'])
  assert.equal(run('--list').status, 0)
})

test('new model versions keep the same routing and role restrictions', (t) => {
  const { run } = fixture(t)
  for (const [id, provider] of [
    ['gpt-test', 'codex'],
    ['claude-opus-test', 'claudeAgent'],
  ]) {
    assert.equal(run('venuta-builder', id, 'medium').status, 0)
    const target = JSON.parse(run('--target', 'venuta-builder').stdout)
    assert.equal(target.model, id)
    assert.equal(target.providerInstanceId, provider)
  }
  for (const family of ['haiku', 'sonnet', 'fable'])
    assert.equal(run('venuta-builder', `claude-${family}-test`, 'medium').status, 1)
})

test('refused assignments leave the role table unchanged', (t) => {
  const { run, read } = fixture(t)
  const before = read()
  for (const args of [
    ['venuta-builder', 'haiku', 'low'],
    ['venuta-scout', 'opus', 'xhigh'],
    ['venuta-builder', 'fable', 'medium'],
    ['coordinator', 'opus', 'max'],
    ['venuta-scout', 'unknown', 'medium'],
    ['unknown', 'opus', 'medium'],
  ])
    assert.equal(run(...args).status, 1)
  assert.deepEqual(read(), before)
})
