# Shipping

Finish a branch and open a PR. Tags and deploys are the human's (`CLAUDE.md`, "Releases and guardrails"); `.github/CODEOWNERS` sets which merges need them.

1. **Clean tree**: `git status` is clean, the branch is off `main`, and no subagent is still editing.
2. **Gate holds**: the gate for the measured size passed on the current `HEAD`. If commits landed since the review, rerun the gate.
3. **History**: small, ordered commits with Conventional Commit titles (`feat:`, `fix:`, `chore:`), no trailing period, `CONTEXT.md` terms.
4. **PR body** in this order: `## Why`, `## What changed`, `## Scope`, then only when there is something to say `## Tradeoffs`, `## Blast radius`, `## Verification` (the commands you ran and their results). The global `pr` skill shapes the evidence. Then `## Agent confidence`: **High** (every acceptance criterion proven by tests or e2e, no review finding open), **Medium** (some path unproven) or **Low** (a risk area unproven), then one line per gap, naming what is unproven or risky (an untested path, a risk area, a gate retry, an open finding).
5. **Evidence** for a change with UI: run `node .claude/skills/venuta-mode/scripts/pr-evidence.mjs <e2e spec> <slug> --grep <the tests this PR changes>` (needs `pnpm db:up` and the app port free: `E2E_PORT`, default 3000). It runs the spec on `origin/main` and on the branch, uploads to the draft release `pr-evidence` (never commit evidence) and prints a `## Evidence` section with one folded `<details>` per test, holding a before/after table of its `shot()` stills. Tag a test `{ tag: '@motion' }` only when the change is motion or timing; that test also gets a GIF and a link to the full video. Append the section to the PR body with `gh pr edit --body-file`.
6. **Push and open the PR** (ready, not draft) without asking; a local commit alone is not a deliverable. Post the last review's report on it as a comment ([venuta-review](../../venuta-review/SKILL.md) step 5). CI runs `pnpm verify` and Playwright on every PR.
7. **Report**: PR link, gate verdict, anything left for the human.
