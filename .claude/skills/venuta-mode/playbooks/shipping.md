# Shipping

Finish a branch and open a PR. Merging, tags and deploys are the human's (`CLAUDE.md`, "Releases and guardrails").

1. **Clean tree**: `git status` is clean, the branch is off `main`, and no subagent is still editing.
2. **Gate holds**: the gate for the measured size passed on the current `HEAD`. If commits landed since the review, rerun the gate.
3. **History**: small, ordered commits with Conventional Commit titles (`feat:`, `fix:`, `chore:`), no trailing period, `CONTEXT.md` terms.
4. **PR body** in this order: `## Why`, `## What changed`, `## Scope`, then only when there is something to say `## Tradeoffs`, `## Blast radius`, `## Verification` (the commands you ran and their results). The global `pr` skill shapes the evidence.
5. **Screenshots** for a change with UI: run `node .claude/skills/venuta-mode/scripts/pr-screenshots.mjs <e2e spec> <slug>` (the spec saves PNGs into `process.env.SHOTS`; needs `pnpm db:up`), then append the block it prints to the PR body with `gh pr edit --body-file`.
6. **Ask** before pushing the branch and opening the PR (ready, not draft). Add the `ready` label only when the user says so: it starts the preview deploy and Playwright in CI.
7. **Report**: PR link, gate verdict, anything left for the human (migrations, auth, payments need human review).
