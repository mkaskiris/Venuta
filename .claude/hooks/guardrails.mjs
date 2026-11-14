#!/usr/bin/env node
// Claude Code PreToolUse guardrail for Venuta (see docs/STACK.md "Guardrails").
// GitHub Free has no branch/tag protection, so this hook is what stops agents from
// pushing to main, force-pushing, creating v* release tags, deploying, or editing CI.
// Reads the hook payload on stdin. Deny -> exit 2 + stderr. Ask -> JSON on stdout.
// Plain Node (no jq, no deps) so it runs the same in Git Bash on Windows and on Linux CI.

import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const HUMAN =
  'Leave this to the human: stop, explain what you wanted to run and why, and ask them to run it ' +
  'in their own terminal. Do not try to work around this guardrail.'

const deny = (what) => ({
  decision: 'deny',
  reason: `BLOCKED by .claude/hooks/guardrails.mjs: ${what}. ${HUMAN}`,
})
const ask = (what) => ({
  decision: 'ask',
  reason: `${what}. Workflows can read every repo secret, so a human must approve this edit.`,
})

const WORKFLOWS = /(^|[\\/])\.github[\\/]workflows([\\/]|$)/i
const isWorkflowPath = (p) => typeof p === 'string' && WORKFLOWS.test(p)

// ---------- shell parsing (good enough for guardrails, not a full shell) ----------

/** Split a command line into segments of words, splitting on ; && || | & newlines ( ) $( and backticks. */
export function segments(command) {
  const out = [[]]
  let word = null
  const push = () => {
    if (word !== null) out.at(-1).push(word)
    word = null
  }
  const split = () => {
    push()
    if (out.at(-1).length) out.push([])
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
      split()
    } else if (c === '>') {
      push()
      out.at(-1).push('>')
      if (command[i + 1] === '>') i++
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
    .replace(/\.(exe|cmd|ps1)$/i, '')
    .toLowerCase()
const WRAPPERS = new Set(['sudo', 'command', 'exec', 'time', 'nohup', 'env', '&'])
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'pwsh', 'powershell'])
const RUNNERS = new Set(['npx', 'pnpx', 'bunx', 'pnpm', 'npm', 'yarn', 'bun'])

/** Drop env assignments and wrapper commands from the front of a segment. */
function strip(words) {
  let i = 0
  while (
    i < words.length &&
    (/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i]) || WRAPPERS.has(base(words[i])))
  )
    i++
  return words.slice(i)
}

// ---------- rules ----------

const GIT_VALUE_OPTS = new Set([
  '-C',
  '-c',
  '--git-dir',
  '--work-tree',
  '--namespace',
  '--config-env',
])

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
  const positional = args.filter((a) => !a.startsWith('-'))
  const shortHas = (letter) => flags.some((f) => /^-[^-]/.test(f) && f.includes(letter))

  if (sub === 'push') return checkPush(args, dir, ctx)
  if (sub === 'reset' && flags.includes('--hard'))
    return deny('`git reset --hard` discards uncommitted work')
  if (sub === 'clean' && (shortHas('f') || flags.includes('--force')))
    return deny('`git clean -f` permanently deletes untracked files')
  if (sub === 'branch') {
    const deleting = shortHas('d') || shortHas('D') || flags.includes('--delete')
    if (deleting && positional.some((p) => p === 'main' || p === 'origin/main'))
      return deny('deleting the `main` branch is not allowed')
  }
  if (sub === 'tag') {
    const listing = flags.some((f) =>
      /^(-l|-n\d*|-d|-v|--list|--delete|--verify|--contains|--no-contains|--points-at|--merged|--no-merged)$/.test(
        f.split('=')[0],
      ),
    )
    const VALUE = /^(-m|-F|-u|--message|--file|--local-user|--sort|--format|--cleanup|--color)$/
    const names = args.filter((a, k) => !a.startsWith('-') && !VALUE.test(args[k - 1] ?? ''))
    if (!listing && names[0]?.startsWith('v'))
      return deny(
        `creating release tag \`${names[0]}\` — only a human creates v* tags (via \`pnpm release\`)`,
      )
  }
  return null
}

const PUSH_VALUE_OPTS = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec'])

function checkPush(args, dir, ctx) {
  const flags = []
  const positional = []
  for (let k = 0; k < args.length; k++) {
    const a = args[k]
    if (PUSH_VALUE_OPTS.has(a)) k++
    else if (a.startsWith('-')) flags.push(a.split('=')[0])
    else positional.push(a)
  }
  const force =
    flags.some((f) => /^--force(-with-lease|-if-includes)?$/.test(f)) ||
    flags.some((f) => /^-[^-]/.test(f) && f.includes('f'))
  if (force || positional.slice(1).some((r) => r.startsWith('+')))
    return deny('force-pushing rewrites shared history')
  for (const f of ['--all', '--mirror', '--tags', '--follow-tags'])
    if (flags.includes(f)) return deny(`\`git push ${f}\` would push \`main\` or release tags`)

  const refspecs = positional.slice(1)
  const current = () => ctx.currentBranch?.(dir)
  if (refspecs.length === 0) {
    if (current() === 'main')
      return deny('pushing `main` (you are on `main`) — merges to main go through a PR')
    return null
  }
  for (const spec of refspecs) {
    const [src, dst = src] = spec.split(':')
    const target = (dst === 'HEAD' || dst === '@' ? current() : dst) ?? ''
    const short = target.replace(/^refs\/heads\//, '')
    if (short === 'main')
      return deny(`pushing to \`main\` (\`${spec}\`) — merges to main go through a PR`)
    if (/^refs\/tags\/v/.test(target) || /^v\d/.test(short) || /^refs\/tags\/v/.test(src))
      return deny(
        `pushing release tag \`${spec}\` — only a human pushes v* tags (via \`pnpm release\`)`,
      )
    if (target.includes('*'))
      return deny(`wildcard refspec \`${spec}\` could push \`main\` or tags`)
  }
  return null
}

function checkWrangler(words) {
  const at = words.findIndex((w) => /^wrangler(@[^\s]*)?$/.test(base(w)))
  if (at === -1) return null
  const pos = words.slice(at + 1).filter((w) => !w.startsWith('-'))
  if (pos.slice(0, 2).some((p) => /^(deploy|rollback|publish)$/.test(p)))
    return deny(
      `\`wrangler ${pos.slice(0, 2).join(' ')}\` — only CI deploys; only a human rolls back`,
    )
  const s = pos.slice(0, 3).indexOf('secret')
  if (s !== -1 && /^(put|delete|bulk)$/.test(pos[s + 1] ?? ''))
    return deny(`\`wrangler secret ${pos[s + 1]}\` changes Worker secrets`)
  return null
}

const READ_ONLY = new Set(
  'cat ls head tail less more grep rg wc diff stat file type dir find get-content gc get-childitem select-string'.split(
    ' ',
  ),
)

function checkSegment(words, cwd, ctx) {
  const w = strip(words)
  if (!w.length) return null
  const cmd = base(w[0])

  // bash -c "...", pwsh -Command "..." -> check the inner script too
  if (SHELLS.has(cmd)) {
    const c = w.findIndex((x) => /^-(c|command)$/i.test(x))
    if (c !== -1 && w[c + 1]) return checkCommand(w[c + 1], cwd, ctx)
  }
  const verdict =
    (cmd === 'git' && checkGit(w, cwd, ctx)) ||
    ((cmd.startsWith('wrangler') || RUNNERS.has(cmd)) && checkWrangler(w)) ||
    (RUNNERS.has(cmd) &&
      (w[1] === 'release' || (w[1] === 'run' && w[2] === 'release')) &&
      deny('`pnpm release` cuts a production release')) ||
    (cmd === 'gh' &&
      w[1] === 'release' &&
      w[2] === 'create' &&
      deny('`gh release create` creates a release tag')) ||
    null
  if (verdict) return verdict

  const readOnly =
    (READ_ONLY.has(cmd) ||
      (cmd === 'git' && /^(log|diff|show|status|blame|ls-files)$/.test(w[1] ?? ''))) &&
    !w.includes('>')
  if (w.some(isWorkflowPath) && !readOnly)
    return ask('This shell command may modify `.github/workflows/`')
  return null
}

export function checkCommand(command, cwd, ctx = {}) {
  let found = null
  for (const seg of segments(command)) {
    const v = checkSegment(seg, cwd, ctx)
    if (v?.decision === 'deny') return v
    found ??= v
  }
  return found
}

/** Decide on one PreToolUse payload. Returns null (allow), or { decision: 'deny' | 'ask', reason }. */
export function evaluate(payload, ctx = {}) {
  const { tool_name: tool = '', tool_input: input = {}, cwd } = payload ?? {}
  if ((tool === 'Bash' || tool === 'PowerShell') && typeof input.command === 'string')
    return checkCommand(input.command, cwd, ctx)
  if (
    /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(tool) &&
    isWorkflowPath(input.file_path ?? input.notebook_path)
  )
    return ask(`Editing \`${input.file_path ?? input.notebook_path}\``)
  if (/^mcp__github__(push_files|create_or_update_file)$/.test(tool)) {
    if (input.branch === 'main') return deny('writing files directly to `main` on GitHub')
    const paths = [input.path, ...(input.files ?? []).map((f) => f?.path)]
    if (paths.some(isWorkflowPath)) return ask('Writing `.github/workflows/` on GitHub')
  }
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
  if (verdict?.decision === 'deny') {
    process.stderr.write(`${verdict.reason}\n`)
    process.exitCode = 2
  } else if (verdict?.decision === 'ask') {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'ask',
          permissionDecisionReason: verdict.reason,
        },
      }),
    )
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
