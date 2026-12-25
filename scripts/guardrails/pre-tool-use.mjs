#!/usr/bin/env node
// Claude Code and Codex both send PreToolUse JSON on stdin and block on exit 2.
import { execFileSync, spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { checkCommand, checkFileWrite, checkPrMerge, checkPrTitle } from './policy.mjs'

/** Decide on one PreToolUse payload. Returns null (allow) or { decision: 'deny', reason }. */
export function evaluate(payload, ctx = {}) {
  const { tool_name: tool = '', tool_input: input = {}, cwd } = payload ?? {}
  if ((tool === 'Bash' || tool === 'PowerShell') && typeof input.command === 'string')
    return checkCommand(input.command, cwd, ctx)
  if (/^mcp__github__(push_files|create_or_update_file)$/.test(tool))
    return checkFileWrite(input.branch)
  if (tool === 'mcp__github__create_pull_request') return checkPrTitle(input.title, input.head)
  if (/^mcp__t3[-_]code__pull_request_create$/.test(tool))
    return checkPrTitle(input.title, input.head ?? ctx.currentBranch?.(cwd))
  if (/^mcp__t3[-_]code__pull_request_merge$/.test(tool))
    return checkPrMerge({ pr: input.number, repo: input.repository }, cwd, ctx)
  // Linear names a PR by its own id, which `gh` can't look up, so these are refused outright.
  if (/^mcp__linear[-_]venuta__(MergePullRequest|EnablePullRequestAutoMerge)$/.test(tool))
    return checkPrMerge({}, cwd, {})
  return null
}

/** The PR's checks as `gh` lists them, or undefined when they can't be read. */
function prChecks({ pr, repo }, dir) {
  const args = ['pr', 'checks', ...(pr ? [String(pr)] : []), ...(repo ? ['--repo', repo] : [])]
  // gh exits non-zero while a check is pending or failed, but still prints the list.
  const { stdout } = spawnSync('gh', [...args, '--json', 'name,bucket'], {
    cwd: dir || undefined,
    encoding: 'utf8',
    timeout: 8000,
  })
  try {
    return JSON.parse(stdout)
  } catch {
    return undefined
  }
}

function currentBranch(dir) {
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
  const verdict = evaluate(payload, { currentBranch, prChecks })
  if (verdict) {
    process.stderr.write(`${verdict.reason}\n`)
    process.exitCode = 2
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
