// Self-test for the guardrail hook. Run: pnpm test:hooks (part of pnpm verify).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { evaluate } from './guardrails.mjs'

const onBranch = (branch) => ({ currentBranch: () => branch })
const run = (command, branch = 'feature-branch', tool = 'Bash') =>
  evaluate({ tool_name: tool, tool_input: { command }, cwd: '.' }, onBranch(branch))?.decision ??
  'allow'

const DENIED = [
  // push to main / force-push
  'git push origin main',
  'git push origin HEAD:main',
  'git push origin feature:refs/heads/main',
  'git push origin --delete main',
  'git push origin :main',
  'git -C apps/web push origin main',
  'git push --force origin feature-branch',
  'git push -f origin feature-branch',
  'git push -uf origin feature-branch',
  'git push --force-with-lease origin feature-branch',
  'git push --force-with-lease=feature-branch origin feature-branch',
  'git push origin +feature-branch',
  'git push --all origin',
  'git push --mirror origin',
  // v* tags
  'git tag v2026.11.14.1',
  'git tag -a v2026.11.14.1 -m "release"',
  'git tag -s -m "release" v1.0.0',
  'git push origin v2026.11.14.1',
  'git push origin refs/tags/v2026.11.14.1',
  'git push --tags',
  'git push --follow-tags origin feature-branch',
  // destructive local git
  'git reset --hard',
  'git reset --hard HEAD~1',
  'git clean -f',
  'git clean -fdx',
  'git branch -D main',
  'git branch --delete --force main',
  // wrangler
  'wrangler deploy',
  'npx wrangler deploy --env production',
  'pnpm --filter @venuta/web exec wrangler deploy',
  'pnpm dlx wrangler@4 rollback',
  'wrangler versions deploy',
  'wrangler secret put STRIPE_SECRET_KEY',
  'wrangler secret delete STRIPE_SECRET_KEY',
  // releases are human-only
  'pnpm release',
  'gh release create v2026.11.14.1',
  // hidden inside compound commands / wrappers
  'pnpm verify && git push origin main',
  'cd apps/web; wrangler deploy',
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
  'git commit -m "fix: wrangler deploy docs, git push origin main"',
  'git status',
  'git reset --soft HEAD~1',
  'git reset HEAD file.ts',
  'git clean -n',
  'git branch -D old-feature',
  'git branch -d main-fixes',
  'git tag',
  'git tag -l "v*"',
  'git tag --list',
  'git tag -d v-test',
  'git tag checkpoint-1',
  'wrangler dev',
  'wrangler types',
  'pnpm --filter @venuta/web cf-typegen',
  'wrangler secret list',
  'pnpm verify',
  'pnpm --filter @venuta/web dev',
  'cat .github/workflows/ci.yml',
  'grep -r node .github/workflows',
  'git diff .github/workflows/ci.yml',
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

describe('PowerShell tool uses the same rules', () => {
  test('denies push to main', () =>
    assert.equal(run('git push origin main', 'x', 'PowerShell'), 'deny'))
  test('allows feature push', () =>
    assert.equal(run('git push origin feat', 'x', 'PowerShell'), 'allow'))
})

describe('.github/workflows edits ask for approval', () => {
  const edit = (tool, file_path) =>
    evaluate({ tool_name: tool, tool_input: { file_path } })?.decision ?? 'allow'
  for (const tool of ['Edit', 'Write', 'MultiEdit']) {
    test(`${tool} on a workflow asks`, () =>
      assert.equal(edit(tool, '.github/workflows/ci.yml'), 'ask'))
  }
  test('Windows absolute path asks', () =>
    assert.equal(edit('Write', 'C:\\repo\\.github\\workflows\\release.yml'), 'ask'))
  test('other .github files are allowed', () =>
    assert.equal(edit('Edit', '.github/CODEOWNERS'), 'allow'))
  test('normal source files are allowed', () =>
    assert.equal(edit('Edit', 'apps/web/src/router.tsx'), 'allow'))
  test('shell writes to a workflow ask', () => {
    assert.equal(run('echo x > .github/workflows/ci.yml'), 'ask')
    assert.equal(run('sed -i s/a/b/ .github/workflows/ci.yml'), 'ask')
    assert.equal(run('rm .github/workflows/ci.yml'), 'ask')
  })
})

describe('GitHub MCP writes', () => {
  const gh = (tool_input) =>
    evaluate({ tool_name: 'mcp__github__push_files', tool_input })?.decision ?? 'allow'
  test('push_files to main is denied', () =>
    assert.equal(gh({ branch: 'main', files: [] }), 'deny'))
  test('push_files of a workflow asks', () =>
    assert.equal(gh({ branch: 'feat', files: [{ path: '.github/workflows/ci.yml' }] }), 'ask'))
  test('push_files to a feature branch is allowed', () =>
    assert.equal(gh({ branch: 'feat', files: [{ path: 'README.md' }] }), 'allow'))
})

describe('hook wire format (spawns the script like Claude Code does)', () => {
  const script = fileURLToPath(new URL('./guardrails.mjs', import.meta.url))
  const hook = (payload) =>
    spawnSync(process.execPath, [script], { input: JSON.stringify(payload), encoding: 'utf8' })

  test('settings.json wires this script for Bash, PowerShell and file edits', () => {
    const settings = JSON.parse(readFileSync(new URL('../settings.json', import.meta.url), 'utf8'))
    const [entry] = settings.hooks.PreToolUse
    assert.match(entry.hooks[0].command, /\.claude\/hooks\/guardrails\.mjs/)
    for (const tool of ['Bash', 'PowerShell', 'Edit', 'Write'])
      assert.match(tool, new RegExp(`^(${entry.matcher})$`))
  })
  test('deny exits 2 with the reason on stderr', () => {
    const r = hook({ tool_name: 'Bash', tool_input: { command: 'git push origin main' } })
    assert.equal(r.status, 2)
    assert.match(r.stderr, /BLOCKED.*Leave this to the human/s)
  })
  test('allow exits 0 silently', () => {
    const r = hook({ tool_name: 'Bash', tool_input: { command: 'git commit -m wip' } })
    assert.equal(r.status, 0)
    assert.equal(r.stdout + r.stderr, '')
  })
  test('ask returns a PreToolUse permissionDecision', () => {
    const r = hook({ tool_name: 'Write', tool_input: { file_path: '.github/workflows/ci.yml' } })
    assert.equal(r.status, 0)
    assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, 'ask')
  })
  test('unparseable input fails open', () => {
    const r = spawnSync(process.execPath, [script], { input: 'not json', encoding: 'utf8' })
    assert.equal(r.status, 0)
  })
})
