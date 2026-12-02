#!/usr/bin/env node
// Claude Code PreToolUse guardrail for Venuta (see docs/STACK.md "Guardrails").
// GitHub Free has no branch protection, so this hook stops agents from pushing to main,
// force-pushing, destroying local work, or closing a ticket with a PR that doesn't finish it.
// Deliberately minimal while there are no
// environments; the stricter release-stage rules are tracked in Linear VEN-5.
// Reads the hook payload on stdin; a deny exits 2 with the reason on stderr.
// Plain Node (no jq, no deps) so it runs the same in Git Bash on Windows and on Linux CI.

import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const deny = (what) => ({
  decision: 'deny',
  reason:
    `BLOCKED by .claude/hooks/guardrails.mjs: ${what}. Leave this to the human: stop, explain ` +
    'what you wanted to run and why, and ask them to run it. Do not work around this guardrail.',
})

// ---------- shell parsing (good enough for guardrails, not a full shell) ----------

/** Split a command line into segments of words, splitting on ; && || | & newlines ( ) $( and backticks. */
export function segments(command) {
  const out = [[]]
  let word = null
  const push = () => {
    if (word !== null) out.at(-1).push(word)
    word = null
  }
  for (let i = 0; i < command.length; i++) {
    const c = command[i]
    if (c === "'") {
      const end = command.indexOf("'", i + 1)
      word = (word ?? '') + command.slice(i + 1, end === -1 ? undefined : end)
      i = end === -1 ? command.length : end
    } else if (c === '"') {
      word ??= ''
      for (i++; i < command.length && command[i] !== '"'; i++) {
        if (command[i] === '\\' && /["\\$`]/.test(command[i + 1] ?? '')) i++
        word += command[i]
      }
    } else if (c === '\\' && i + 1 < command.length) {
      word = (word ?? '') + command[++i]
    } else if (/\s/.test(c) && c !== '\n') {
      push()
    } else if (/[;&|\n()`]/.test(c) || (c === '$' && command[i + 1] === '(')) {
      push()
      if (out.at(-1).length) out.push([])
    } else {
      word = (word ?? '') + c
    }
  }
  push()
  return out.filter((s) => s.length)
}

const base = (w) =>
  w
    .replace(/^.*[\\/]/, '')
    .replace(/\.(exe|cmd)$/i, '')
    .toLowerCase()
const WRAPPERS = new Set(['sudo', 'command', 'exec', 'time', 'nohup', 'env', '&'])
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'pwsh', 'powershell'])

// ---------- rules ----------

const GIT_VALUE_OPTS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace'])
const PUSH_VALUE_OPTS = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec'])

function checkGit(words, cwd, ctx) {
  let i = 1
  let dir = cwd
  while (i < words.length && words[i].startsWith('-')) {
    if (GIT_VALUE_OPTS.has(words[i])) {
      if (words[i] === '-C') dir = resolve(dir ?? '.', words[i + 1] ?? '.')
      i++
    }
    i++
  }
  const sub = words[i]
  const args = words.slice(i + 1)
  const flags = args.filter((a) => a.startsWith('-'))
  const shortHas = (letter) => flags.some((f) => /^-[^-]/.test(f) && f.includes(letter))

  if (sub === 'push') return checkPush(args, dir, ctx)
  if (sub === 'reset' && flags.includes('--hard'))
    return deny('`git reset --hard` discards uncommitted work')
  if (sub === 'clean' && (shortHas('f') || flags.includes('--force')))
    return deny('`git clean -f` permanently deletes untracked files')
  if (sub === 'branch' && (shortHas('d') || shortHas('D') || flags.includes('--delete')))
    if (args.some((a) => a === 'main' || a === 'origin/main'))
      return deny('deleting the `main` branch is not allowed')
  return null
}

function checkPush(args, dir, ctx) {
  const flags = []
  const positional = []
  for (let k = 0; k < args.length; k++) {
    if (PUSH_VALUE_OPTS.has(args[k])) k++
    else if (args[k].startsWith('-')) flags.push(args[k].split('=')[0])
    else positional.push(args[k])
  }
  const refspecs = positional.slice(1)
  if (
    flags.some((f) => /^--force(-with-lease|-if-includes)?$/.test(f)) ||
    shortFlag(flags, 'f') ||
    refspecs.some((r) => r.startsWith('+'))
  )
    return deny('force-pushing rewrites shared history')
  if (flags.includes('--all') || flags.includes('--mirror'))
    return deny('`git push --all/--mirror` would push `main`')

  const current = () => ctx.currentBranch?.(dir)
  if (refspecs.length === 0)
    return current() === 'main' ? deny('pushing `main` (you are on `main`); use a PR') : null
  for (const spec of refspecs) {
    const dst = spec.split(':').at(-1)
    const target = (dst === 'HEAD' || dst === '@' ? current() : dst) ?? ''
    if (target.replace(/^refs\/heads\//, '') === 'main')
      return deny(`pushing to \`main\` (\`${spec}\`); use a PR`)
    if (target.includes('*')) return deny(`wildcard refspec \`${spec}\` could push \`main\``)
  }
  return null
}

const shortFlag = (flags, letter) => flags.some((f) => /^-[^-]/.test(f) && f.includes(letter))

function checkSegment(words, cwd, ctx) {
  let i = 0
  while (i < words.length && (/^[A-Za-z_]\w*=/.test(words[i]) || WRAPPERS.has(base(words[i])))) i++
  const w = words.slice(i)
  const cmd = base(w[0] ?? '')
  if (SHELLS.has(cmd)) {
    // bash -c "...", pwsh -Command "..." -> check the inner script
    const c = w.findIndex((x) => /^-(c|command)$/i.test(x))
    if (c !== -1 && w[c + 1]) return checkCommand(w[c + 1], cwd, ctx)
  }
  if (cmd === 'gh') return checkGhPrCreate(w, cwd, ctx)
  return cmd === 'git' ? checkGit(w, cwd, ctx) : null
}

// Linear links a PR to each ticket id in its title or branch name and marks that ticket Done on
// merge, so a PR names a ticket in both or neither: only the ticket's own PR finishes it.
// An ADR-only PR titled "(VEN-56)" closed VEN-56 this way, and a retro branch named after it nearly did again.
const ticketIds = (text) =>
  new Set(
    [...String(text ?? '').matchAll(/(?:^|[^a-z0-9])(ven-\d+)(?!\d)/gi)].map((m) =>
      m[1].toUpperCase(),
    ),
  )

export function checkPrTitle(title, head) {
  // Factory branches are named after the job, and the factory closes the job's own ticket on merge.
  if (head?.startsWith('machinist/')) return null
  const inTitle = ticketIds(title)
  const inBranch = ticketIds(head)
  const id = [...inTitle, ...inBranch].find((t) => !(inTitle.has(t) && inBranch.has(t)))
  if (!id) return null
  const where = inTitle.has(id)
    ? `the title names ${id} but branch \`${head}\` doesn't`
    : `branch \`${head}\` names ${id} but the title doesn't`
  return {
    decision: 'deny',
    reason:
      `BLOCKED by .claude/hooks/guardrails.mjs: ${where}, and Linear marks ${id} Done when ` +
      `this merges. If the PR finishes ${id}, name it in both the title and the branch. If not, ` +
      `drop it from both (rename the branch) and write "Part of ${id}" in the body, which links ` +
      'without closing.',
  }
}

function checkGhPrCreate(words, cwd, ctx) {
  if (words[1] !== 'pr' || words[2] !== 'create') return null
  const value = (...names) => {
    const k = words.findIndex((x) => names.includes(x.split('=')[0]))
    if (k === -1) return undefined
    return words[k].includes('=') ? words[k].slice(words[k].indexOf('=') + 1) : words[k + 1]
  }
  return checkPrTitle(value('--title', '-t'), value('--head', '-H') ?? ctx.currentBranch?.(cwd))
}

export function checkCommand(command, cwd, ctx = {}) {
  for (const seg of segments(command)) {
    const verdict = checkSegment(seg, cwd, ctx)
    if (verdict) return verdict
  }
  return null
}

/** Decide on one PreToolUse payload. Returns null (allow) or { decision: 'deny', reason }. */
export function evaluate(payload, ctx = {}) {
  const { tool_name: tool = '', tool_input: input = {}, cwd } = payload ?? {}
  if ((tool === 'Bash' || tool === 'PowerShell') && typeof input.command === 'string')
    return checkCommand(input.command, cwd, ctx)
  if (/^mcp__github__(push_files|create_or_update_file)$/.test(tool) && input.branch === 'main')
    return deny('writing files directly to `main` on GitHub; use a PR')
  if (tool === 'mcp__github__create_pull_request') return checkPrTitle(input.title, input.head)
  if (tool === 'mcp__t3-code__pull_request_create')
    return checkPrTitle(input.title, ctx.currentBranch?.(cwd))
  return null
}

export function currentBranch(dir) {
  try {
    return execFileSync('git', ['symbolic-ref', '--short', 'HEAD'], {
      cwd: dir || undefined,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return undefined
  }
}

async function main() {
  let raw = ''
  for await (const chunk of process.stdin) raw += chunk
  let payload
  try {
    payload = JSON.parse(raw)
  } catch {
    process.stderr.write('guardrails: could not parse hook input; allowing\n')
    return
  }
  const verdict = evaluate(payload, { currentBranch })
  if (verdict) {
    process.stderr.write(`${verdict.reason}\n`)
    process.exitCode = 2
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
