// Self-test for the guardrail hook. Run: pnpm test:hooks (part of pnpm verify).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { evaluate } from './guardrails.mjs'

const run = (command, branch = 'feature-branch', tool = 'Bash') =>
  evaluate({ tool_name: tool, tool_input: { command }, cwd: '.' }, { currentBranch: () => branch })
    ?.decision ?? 'allow'

const DENIED = [
  // push to main
  'git push origin main',
  'git push origin HEAD:main',
  'git push origin feature:refs/heads/main',
  'git push origin --delete main',
  'git push origin :main',
  'git -C apps/web push origin main',
  'git push --all origin',
  'git push --mirror origin',
  // force-push, any branch
  'git push --force origin feature-branch',
  'git push -f origin feature-branch',
  'git push -uf origin feature-branch',
  'git push --force-with-lease origin feature-branch',
  'git push --force-with-lease=feature-branch origin feature-branch',
  'git push origin +feature-branch',
  // destructive local git
  'git reset --hard',
  'git reset --hard HEAD~1',
  'git clean -f',
  'git clean -fdx',
  'git branch -D main',
  'git branch --delete --force main',
  // hidden inside compound commands / wrappers
  'pnpm verify && git push origin main',
  'FOO=1 git push --force',
  'bash -c "git push origin main"',
  'echo $(git reset --hard)',
]

const ALLOWED = [
  'git push origin feature-branch',
  'git push -u origin feature-branch',
  'git push origin HEAD',
  'git push',
  'git push origin main-fixes',
  'git commit -m "fix: docs, git push origin main"',
  'git status',
  'git reset --soft HEAD~1',
  'git clean -n',
  'git branch -D old-feature',
  'git branch -d main-fixes',
  // not guarded yet; release-stage rules are tracked in Linear VEN-5
  'git tag v2026.11.14.1',
  'git push origin v2026.11.14.1',
  'wrangler deploy',
  'wrangler rollback',
  'echo x > .github/workflows/ci.yml',
]

describe('Bash commands', () => {
  for (const cmd of DENIED) test(`denies: ${cmd}`, () => assert.equal(run(cmd), 'deny'))
  for (const cmd of ALLOWED) test(`allows: ${cmd}`, () => assert.equal(run(cmd), 'allow'))
})

describe('current branch matters for bare pushes', () => {
  test('`git push` on main is denied', () => assert.equal(run('git push', 'main'), 'deny'))
  test('`git push origin HEAD` on main is denied', () =>
    assert.equal(run('git push origin HEAD', 'main'), 'deny'))
  test('`git push -u origin feature` on main is allowed', () =>
    assert.equal(run('git push -u origin feature', 'main'), 'allow'))
})

describe('other tools', () => {
  test('PowerShell uses the same rules', () => {
    assert.equal(run('git push origin main', 'x', 'PowerShell'), 'deny')
    assert.equal(run('git push origin feat', 'x', 'PowerShell'), 'allow')
  })
  const gh = (branch) =>
    evaluate({ tool_name: 'mcp__github__push_files', tool_input: { branch, files: [] } })
      ?.decision ?? 'allow'
  test('GitHub MCP push_files to main is denied', () => assert.equal(gh('main'), 'deny'))
  test('GitHub MCP push_files to a feature branch is allowed', () =>
    assert.equal(gh('feat'), 'allow'))
  test('file edits are not guarded', () =>
    assert.equal(evaluate({ tool_name: 'Write', tool_input: { file_path: 'x.ts' } }), null))
})

describe('hook wire format (spawns the script like Claude Code does)', () => {
  const script = fileURLToPath(new URL('./guardrails.mjs', import.meta.url))
  const hook = (input) => spawnSync(process.execPath, [script], { input, encoding: 'utf8' })
  const bash = (command) => hook(JSON.stringify({ tool_name: 'Bash', tool_input: { command } }))

  test('settings.json wires this script for Bash and PowerShell', () => {
    const settings = JSON.parse(readFileSync(new URL('../settings.json', import.meta.url), 'utf8'))
    const [entry] = settings.hooks.PreToolUse
    assert.match(entry.hooks[0].command, /\.claude\/hooks\/guardrails\.mjs/)
    for (const tool of ['Bash', 'PowerShell'])
      assert.match(tool, new RegExp(`^(${entry.matcher})$`))
  })
  test('deny exits 2 with the reason on stderr', () => {
    const r = bash('git push origin main')
    assert.equal(r.status, 2)
    assert.match(r.stderr, /BLOCKED.*Leave this to the human/s)
  })
  test('allow exits 0 silently', () => {
    const r = bash('git commit -m wip')
    assert.equal(r.status, 0)
    assert.equal(r.stdout + r.stderr, '')
  })
  test('unparseable input fails open', () => assert.equal(hook('not json').status, 0))
})
