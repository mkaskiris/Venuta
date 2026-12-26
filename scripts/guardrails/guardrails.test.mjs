// Self-test for the guardrail hook. Run: pnpm test:tooling (part of pnpm verify).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { evaluate } from './pre-tool-use.mjs'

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
  // package managers other than pnpm
  'npm install zod',
  'npx cowsay hi',
  'cd apps/web && yarn add zod',
  'bunx cowsay hi',
  'corepack npm install',
  '/usr/bin/npm ci',
  'CI=1 npm ci',
  'bash -c "npm install zod"',
  'pip3 install requests',
  'pip3.13 install requests',
  'pipenv install requests',
  'python3 -m pip install requests',
  'uvx ruff',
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
  'pnpm add zod',
  'pnpm dlx cowsay hi',
  'command -v npm',
  'rg npm docs',
  'git commit -m "chore: drop npm install"',
  'python3 -m json.tool package.json',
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

describe('a push is judged by the folder its command has moved to', () => {
  const branches = { '/main': 'main', '/main/apps': 'main', '/tree': 'chore/retro' }
  const from = (cwd, command) =>
    evaluate(
      { tool_name: 'Bash', tool_input: { command }, cwd },
      { currentBranch: (dir) => branches[dir] },
    )?.decision ?? 'allow'

  for (const [cwd, command, expected] of [
    ['/main', 'cd /tree && git push -u origin HEAD', 'allow'],
    ['/main', 'cd /tree && git commit -m x && git push', 'allow'],
    ['/main', 'git -C /tree push origin HEAD', 'allow'],
    ['/main', 'cd /tree && git -C ../main push', 'deny'],
    ['/tree', 'cd /main && git push origin HEAD', 'deny'],
    ['/tree', 'cd /main\ncd apps; git push', 'deny'],
    ['/tree', 'bash -c "cd /main && git push"', 'deny'],
    // a subshell's cd ends with it
    ['/main', '(cd /tree && pnpm test); git push', 'deny'],
    ['/main', '(cd /tree) && (git push)', 'deny'],
    ['/tree', '(cd /main && git status) && git push', 'allow'],
    ['/tree', 'cd /main && ((git push))', 'deny'],
    // a folder it can't read off the command
    ['/tree', 'cd "$DIR" && git push', 'deny'],
    ['/tree', 'git -C "$DIR" push origin HEAD', 'deny'],
    ['/tree', 'cd "$DIR" && git push origin chore/retro', 'allow'],
    ['/tree', 'cd "$(git rev-parse --show-toplevel)" && git push', 'allow'],
    ['/tree', 'cd $(git rev-parse --show-toplevel) && git push', 'allow'],
    ['/main', 'cd `git rev-parse --show-toplevel` && git push', 'deny'],
    ['/tree', 'cd /main && git status && cd - && git push', 'allow'],
    ['/main', 'cd /tree && git status && cd - && git push', 'deny'],
    ['/tree', 'cd "$DIR" && gh pr create --title "feat: x"', 'deny'],
    ['/tree', 'cd "$DIR" && gh pr create --title "feat: x" --head chore/retro', 'allow'],
  ])
    test(`in ${cwd}: ${JSON.stringify(command)} is ${expected}`, () =>
      assert.equal(from(cwd, command), expected))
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

describe('a PR title names only the ticket its branch carries', () => {
  const t3 = (title, branch) =>
    evaluate(
      { tool_name: 'mcp__t3-code__pull_request_create', tool_input: { title, body: '' } },
      { currentBranch: () => branch },
    )?.decision ?? 'allow'
  const github = (title, head) =>
    evaluate({ tool_name: 'mcp__github__create_pull_request', tool_input: { title, head } })
      ?.decision ?? 'allow'

  test('an ADR PR naming the ticket from another branch is denied', () =>
    assert.equal(t3('docs(adr): module boundaries (VEN-56)', 'me/adr-module-boundaries'), 'deny'))
  test("the ticket's own branch may name it", () =>
    assert.equal(t3('feat: orders (VEN-56)', 'me/ven-56-every-registration'), 'allow'))
  test('a branch carrying a longer id does not count', () =>
    assert.equal(t3('feat: x (VEN-5)', 'me/ven-56-orders'), 'deny'))
  test('a branch naming a ticket the title omits is denied', () =>
    assert.equal(t3('chore(agents): retro', 'chore/retro-ven-56-closed'), 'deny'))
  test('a title without a ticket id is allowed', () =>
    assert.equal(t3('chore(agents): retro', 'chore/retro'), 'allow'))
  test("a factory job's branch may name its ticket in the title", () =>
    assert.equal(t3('test: one pool per file (VEN-43)', 'machinist/t_2d0073689e032347'), 'allow'))
  test('GitHub MCP checks its head branch', () => {
    assert.equal(github('fix: x (VEN-9)', 'chore/other'), 'deny')
    assert.equal(github('fix: x (VEN-9)', 'feat/ven-9-x'), 'allow')
  })
  test('gh pr create checks --title against --head or the current branch', () => {
    assert.equal(run('gh pr create --title "docs: x (VEN-56)" --body y', 'docs/x'), 'deny')
    assert.equal(run('gh pr create -t "feat: x (VEN-56)" -H me/ven-56-x', 'docs/x'), 'allow')
    assert.equal(run('gh pr create --title="feat: x (VEN-56)"', 'feat/ven-56-x'), 'allow')
  })
  test('T3 uses the explicit PR head when it differs from the current branch', () => {
    const pr = (head) =>
      evaluate(
        {
          tool_name: 'mcp__t3_code__pull_request_create',
          tool_input: { title: 'Fix VEN-9', head },
        },
        { currentBranch: () => 'feature/ven-9' },
      )
    assert.equal(pr('unrelated')?.decision, 'deny')
    assert.equal(pr('fix/ven-9'), null)
    assert.equal(pr(undefined), null)
  })
})

describe('a PR merges only once verify and e2e have passed', () => {
  const pass = (...names) => names.map((name) => ({ name, bucket: 'pass' }))
  const merge = (payload, checks) => {
    const asked = []
    const verdict = evaluate(
      { cwd: '.', ...payload },
      {
        prChecks: (target) => {
          asked.push(target)
          return checks
        },
      },
    )
    return { decision: verdict?.decision ?? 'allow', reason: verdict?.reason, asked }
  }
  const gh = (command, checks) => merge({ tool_name: 'Bash', tool_input: { command } }, checks)
  const green = pass('changes', 'verify', 'e2e')

  test('both passed is allowed', () =>
    assert.equal(gh('gh pr merge 208 --squash', green).decision, 'allow'))
  test('e2e not listed yet is denied', () => {
    const r = gh('gh pr merge 208 --squash', pass('changes', 'verify', 'e2e-shard (1/2)'))
    assert.equal(r.decision, 'deny')
    assert.match(r.reason, /`e2e` has not passed/)
  })
  for (const bucket of ['pending', 'fail', 'cancel', 'skipping'])
    test(`a required check in state ${bucket} is denied`, () =>
      assert.equal(
        gh('gh pr merge 208', [...pass('verify'), { name: 'e2e', bucket }]).decision,
        'deny',
      ))
  test('unreadable checks are denied', () => {
    const r = gh('gh pr merge 208 --admin', undefined)
    assert.equal(r.decision, 'deny')
    assert.match(r.reason, /could not be read/)
  })
  test('it checks the PR and repo the command names', () => {
    const asked = (command) => gh(command, green).asked
    assert.deepEqual(asked('gh pr merge --match-head-commit abc -t "x y" 208 -R o/r'), [
      { pr: '208', repo: 'o/r' },
    ])
    assert.deepEqual(asked('gh pr merge --squash --repo=o/r'), [{ pr: undefined, repo: 'o/r' }])
    assert.deepEqual(asked('gh pr checks 208 && gh pr view 208'), [])
  })
  test('the T3 merge tool follows the same rule', () => {
    const t3 = (checks) =>
      merge({ tool_name: 'mcp__t3-code__pull_request_merge', tool_input: { number: 208 } }, checks)
    assert.equal(t3(green).decision, 'allow')
    assert.equal(t3(pass('verify')).decision, 'deny')
  })
  test('Linear merges are denied', () =>
    assert.equal(
      merge({ tool_name: 'mcp__linear-venuta__MergePullRequest' }, green).decision,
      'deny',
    ))
})

describe('PreToolUse wire format', () => {
  const script = fileURLToPath(new URL('./pre-tool-use.mjs', import.meta.url))
  const hook = (input) => spawnSync(process.execPath, [script], { input, encoding: 'utf8' })
  const bash = (command) => hook(JSON.stringify({ tool_name: 'Bash', tool_input: { command } }))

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

for (const config of ['.claude/settings.json', '.codex/hooks.json']) {
  test(`${config} routes shell and MCP tools to the shared hook`, () => {
    const settings = JSON.parse(readFileSync(new URL(`../../${config}`, import.meta.url), 'utf8'))
    const [entry] = settings.hooks.PreToolUse
    for (const tool of [
      'Bash',
      'PowerShell',
      'mcp__github__push_files',
      'mcp__github__create_or_update_file',
      'mcp__github__create_pull_request',
      'mcp__t3-code__pull_request_create',
      'mcp__t3_code__pull_request_create',
    ])
      assert.match(tool, new RegExp(`^(${entry.matcher})$`))
    const [handler] = entry.hooks
    assert.equal(handler.type, 'command')
    const root = config.startsWith('.claude')
      ? '$CLAUDE_PROJECT_DIR'
      : '$(git rev-parse --show-toplevel)'
    assert.equal(handler.command, `node "${root}/scripts/guardrails/pre-tool-use.mjs"`)
  })
}
