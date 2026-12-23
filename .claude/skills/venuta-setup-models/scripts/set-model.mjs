#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs'

const file = new URL('../../venuta-mode/models.json', import.meta.url)
const roles = JSON.parse(readFileSync(file, 'utf8'))
const aliases = new Map([
  ['haiku', 'claude-haiku-5-5'],
  ['sonnet', 'claude-sonnet-5-5'],
  ['opus', 'claude-opus-5-6'],
  ['fable', 'claude-fable-5-2'],
])
const efforts = ['low', 'medium', 'high', 'xhigh']
const claudeFamily = (model) => model.match(/^claude-([a-z]+)(?:-|$)/)?.[1]

function fail(message) {
  console.error(`refused: ${message}`)
  process.exit(1)
}

function validate(role, { model, effort }) {
  if (!Object.hasOwn(roles, role)) fail(`unknown role "${role}"; run --list`)
  if (!/^(?:claude|gpt)-[a-z0-9][a-z0-9.-]*$/.test(model))
    fail('use a claude-* or gpt-* model ID from the T3 catalog')
  if (!efforts.includes(effort)) fail(`effort must be one of ${efforts.join(', ')}`)
  if (
    claudeFamily(model) === 'haiku' &&
    !['venuta-scout', 'venuta-merge-gate'].includes(role) &&
    !role.startsWith('venuta-reviewer-')
  )
    fail('Haiku is read-only')
  if (claudeFamily(model) === 'sonnet' && !['venuta-scout', 'venuta-builder-lite'].includes(role))
    fail('Sonnet is for narrow, simple work only')
}

const [action = '--list', name, effort, flag] = process.argv.slice(2)
if (action === '--list') {
  for (const [role, assignment] of Object.entries(roles)) {
    validate(role, assignment)
    console.log(`${role.padEnd(30)} ${assignment.model.padEnd(20)} ${assignment.effort}`)
  }
} else if (action === '--target') {
  const assignment = roles[name]
  if (!Object.hasOwn(roles, name)) fail('unknown role; run --list')
  validate(name, assignment)
  const codex = assignment.model.startsWith('gpt-')
  console.log(
    JSON.stringify({
      providerInstanceId: codex ? 'codex' : 'claudeAgent',
      model: assignment.model,
      options: { [codex ? 'reasoningEffort' : 'effort']: assignment.effort },
    }),
  )
} else {
  const model = aliases.get(name) ?? name
  validate(action, { model, effort })
  if ((claudeFamily(model) === 'fable' || effort === 'xhigh') && flag !== '--user-asked')
    fail('Fable and xhigh require an explicit user request (--user-asked)')
  roles[action] = { model, effort }
  writeFileSync(file, `${JSON.stringify(roles, null, 2)}\n`)
  console.log(`${action}: ${model} / ${effort}`)
}
