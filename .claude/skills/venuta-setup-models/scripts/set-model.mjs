#!/usr/bin/env node
// Shows or sets the model and effort of the Venuta subagents, enforcing the model rules
// in ../../venuta-mode/gates.md.
// Usage: set-model.mjs --list
//        set-model.mjs <agent> <haiku|sonnet|opus|fable> <low|medium|high|xhigh> [--user-asked]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const AGENTS_DIR = '.claude/agents'
const MODELS = ['haiku', 'sonnet', 'opus', 'fable']
const EFFORTS = ['low', 'medium', 'high', 'xhigh']
const WRITE_TOOLS = ['Edit', 'Write', 'NotebookEdit']

const fail = (msg) => {
  console.error(`refused: ${msg}`)
  process.exit(1)
}

const field = (text, name) => text.match(new RegExp(`^${name}:\\s*(.*)$`, 'm'))?.[1].trim()

const agents = readdirSync(AGENTS_DIR)
  .filter((f) => /^venuta-.*\.md$/.test(f))
  .map((f) => ({ file: join(AGENTS_DIR, f), text: readFileSync(join(AGENTS_DIR, f), 'utf8') }))

const args = process.argv.slice(2)

if (args[0] === '--list' || args.length === 0) {
  for (const { text } of agents) {
    const tools = field(text, 'tools') ?? 'all'
    console.log(
      `${field(text, 'name').padEnd(22)} ${field(text, 'model').padEnd(7)} ${field(text, 'effort').padEnd(7)} tools: ${tools}`,
    )
  }
  process.exit(0)
}

const [name, model, effort] = args
const userAsked = args.includes('--user-asked')
const agent = agents.find((a) => field(a.text, 'name') === name)

if (!agent) fail(`unknown agent "${name}"; run --list`)
if (!MODELS.includes(model)) fail(`model must be one of ${MODELS.join(', ')}`)
if (effort === 'max') fail('max effort is never used')
if (!EFFORTS.includes(effort)) fail(`effort must be one of ${EFFORTS.join(', ')}`)
if (effort === 'xhigh' && !userAsked)
  fail('xhigh only when the user explicitly asks (--user-asked)')
if (model === 'fable' && !userAsked) fail('fable only when the user explicitly asks (--user-asked)')

const tools = field(agent.text, 'tools')
const canWrite = !tools || WRITE_TOOLS.some((t) => tools.split(/,\s*/).includes(t))
if (model === 'haiku' && canWrite) fail(`haiku is read-only; ${name} can edit files`)

const updated = agent.text
  .replace(/^model:.*$/m, `model: ${model}`)
  .replace(/^effort:.*$/m, `effort: ${effort}`)
writeFileSync(agent.file, updated)
console.log(`${name}: ${model} / ${effort}`)
