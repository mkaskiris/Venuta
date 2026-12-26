import { homedir } from 'node:os'
import { resolve } from 'node:path'

const deny = (what) => ({
  decision: 'deny',
  reason:
    `BLOCKED by scripts/guardrails/policy.mjs: ${what}. Leave this to the human: stop, explain ` +
    'what you wanted to run and why, and ask them to run it. Do not work around this guardrail.',
})

// ---------- shell parsing (good enough for guardrails, not a full shell) ----------

/** Split a command line into segments of words, splitting on ; && || | & newlines ( ) $( and backticks. */
function segments(command) {
  let shell = {}
  const out = [{ words: [], shell }]
  let word = null
  const push = () => {
    if (word !== null) out.at(-1).words.push(word)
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
      if (c === '(') shell = { parent: shell }
      if (c === ')') shell = shell.parent ?? shell
      if (out.at(-1).words.length) out.push({ words: [], shell })
      else out.at(-1).shell = shell
    } else {
      word = (word ?? '') + c
    }
  }
  push()
  return out.filter((s) => s.words.length)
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

// A folder held in a variable stays unresolved here, so it has no branch.
const moveTo = (target, dir) => resolve(dir ?? '.', target.replace(/^~(?=\/|$)/, homedir()))

function checkGit(words, cwd, ctx) {
  let i = 1
  let dir = cwd
  while (i < words.length && words[i].startsWith('-')) {
    if (GIT_VALUE_OPTS.has(words[i])) {
      if (words[i] === '-C') dir = moveTo(words[i + 1] ?? '.', dir)
      i++
    }
    i++
  }
  const sub = words[i]
  const args = words.slice(i + 1)
  const flags = args.filter((a) => a.startsWith('-'))
  if (sub === 'push') return checkPush(args, dir, ctx)
  if (sub === 'reset' && flags.includes('--hard'))
    return deny('`git reset --hard` discards uncommitted work')
  if (sub === 'clean' && (shortFlag(flags, 'f') || flags.includes('--force')))
    return deny('`git clean -f` permanently deletes untracked files')
  if (
    sub === 'branch' &&
    (shortFlag(flags, 'd') || shortFlag(flags, 'D') || flags.includes('--delete'))
  )
    if (args.some((a) => a === 'main' || a === 'origin/main'))
      return deny('deleting the `main` branch is not allowed')
  return null
}

const unknownBranch = (example) => ({
  decision: 'deny',
  reason:
    "BLOCKED by scripts/guardrails/policy.mjs: can't tell which branch this is about. Name it: " +
    `\`${example}\`.`,
})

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
  if (refspecs.length === 0) {
    const branch = current()
    if (!branch) return unknownBranch('git push origin <branch>')
    return branch === 'main' ? deny('pushing `main` (you are on `main`); use a PR') : null
  }
  for (const spec of refspecs) {
    const dst = spec.split(':').at(-1)
    const target = dst === 'HEAD' || dst === '@' ? current() : dst
    if (target === undefined) return unknownBranch('git push origin <branch>')
    if (target.replace(/^refs\/heads\//, '') === 'main')
      return deny(`pushing to \`main\` (\`${spec}\`); use a PR`)
    if (target.includes('*')) return deny(`wildcard refspec \`${spec}\` could push \`main\``)
  }
  return null
}

const shortFlag = (flags, letter) => flags.some((f) => /^-[^-]/.test(f) && f.includes(letter))

// The release-age, trust and build-script rules in pnpm-workspace.yaml bind only pnpm.
const OTHER_PACKAGE_MANAGERS = new Set(
  'npm npx yarn yarnpkg bun bunx corepack pip pipx pipenv uv uvx poetry pdm'.split(' '),
)

function checkPackageManager(words) {
  const cmd = base(words[0] ?? '')
  const viaPython = /^(python[\d.]*|py)$/.test(cmd) && words[1] === '-m'
  const tool = viaPython ? base(words[2] ?? '') : cmd
  if (!OTHER_PACKAGE_MANAGERS.has(tool.replace(/[\d.]+$/, ''))) return null
  return {
    decision: 'deny',
    reason:
      `BLOCKED by scripts/guardrails/policy.mjs: \`${tool}\` skips the supply-chain rules in ` +
      'pnpm-workspace.yaml. Use `pnpm add`, `pnpm exec` for an installed tool or `pnpm dlx` for a ' +
      'one-off. If pnpm cannot do it, stop and ask the human to run it.',
  }
}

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
  if (cmd === 'gh') return checkGhPrCreate(w, cwd, ctx) ?? checkGhPrMerge(w, cwd, ctx)
  return cmd === 'git' ? checkGit(w, cwd, ctx) : checkPackageManager(w)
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
      `BLOCKED by scripts/guardrails/policy.mjs: ${where}, and Linear marks ${id} Done when ` +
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
  const head = value('--head', '-H') ?? ctx.currentBranch?.(cwd)
  if (!head) return unknownBranch('gh pr create --head <branch>')
  return checkPrTitle(value('--title', '-t'), head)
}

const MERGE_VALUE_OPTS = new Set(
  '-R --repo -b --body -F --body-file -t --subject -A --author-email --match-head-commit'.split(
    ' ',
  ),
)

function checkGhPrMerge(words, cwd, ctx) {
  if (words[1] !== 'pr' || words[2] !== 'merge') return null
  let pr
  let repo
  for (let k = 3; k < words.length; k++) {
    const [name, inline] = words[k].split(/=(.*)/s)
    if (!name.startsWith('-')) pr ??= words[k]
    else if (MERGE_VALUE_OPTS.has(name)) {
      const value = inline ?? words[++k]
      if (name === '-R' || name === '--repo') repo = value
    }
  }
  return checkPrMerge({ pr, repo }, cwd, ctx)
}

const REQUIRED_CHECKS = ['verify', 'e2e']

/**
 * The owner's account may bypass the ruleset, so GitHub merges a PR whose checks are still running,
 * and it lists `e2e` only once the shards finish, so "all checks passed" can come too early.
 */
export function checkPrMerge({ pr, repo }, cwd, ctx) {
  const checks = ctx.prChecks?.({ pr, repo }, cwd)
  const missing = REQUIRED_CHECKS.filter(
    (name) => !checks?.some((c) => c.name === name && c.bucket === 'pass'),
  )
  if (!missing.length) return null
  const state = checks
    ? `${missing.map((n) => `\`${n}\``).join(' and ')} ${missing.length > 1 ? 'have' : 'has'} not passed on this PR`
    : "this PR's checks could not be read"
  return {
    decision: 'deny',
    reason:
      `BLOCKED by scripts/guardrails/policy.mjs: ${state}. Merge with a separate ` +
      '`gh pr merge <number>` once `gh pr checks <number>` lists both `verify` and `e2e` as ' +
      'passed; `e2e` is missing from that list until its shards finish.',
  }
}

const folderOf = (shell) => shell && (shell.dir ?? folderOf(shell.parent))

export function checkCommand(command, cwd, ctx = {}) {
  const inPlace = command.replace(
    /\$\(git rev-parse --show-toplevel\)|`git rev-parse --show-toplevel`/g,
    '.',
  )
  for (const { words, shell } of segments(inPlace)) {
    shell.dir ??= folderOf(shell.parent) ?? cwd
    if (words[0] === 'cd') {
      const target = words.slice(1).find((w) => w === '-' || !w.startsWith('-')) ?? '~'
      const next = target === '-' ? shell.previous : moveTo(target, shell.dir)
      shell.previous = shell.dir
      shell.dir = next ?? shell.dir
      continue
    }
    const verdict = checkSegment(words, shell.dir, ctx)
    if (verdict) return verdict
  }
  return null
}

export function checkFileWrite(branch) {
  return branch === 'main' ? deny('writing files directly to `main` on GitHub; use a PR') : null
}
