# Gates

## Size and risk

Size sets how much checking a change gets; risk adds the reviewer that finds bugs. They are measured separately. Tests and translations spread a small change over many files, so file count only decides S.

| Size | Rule |
|---|---|
| **docs** | Only Markdown, or code edits that change nothing but comments |
| **S** | ≤ 2 files, ≤ 100 changed lines |
| **M** | Neither S nor L |
| **L** | > 400 changed lines, or several tickets |

**Risk**, at any size: a migration or table definition (`packages/db/drizzle/`, `tables.ts`), a repository (`packages/db/src/**/*.repository.ts`, where `org_id` scoping lives), `apps/web/src/auth/`, payments, `.github/`.

Plan with your judgement; before gating, measure with `node .claude/skills/venuta-mode/scripts/size.mjs [base]` and gate at the larger size and every risk either of you found.

## Checks

| Size | Checks |
|---|---|
| **docs** | `pnpm check:links`; when content is cut, one Spec reviewer checks that nothing agent-relevant was lost (`git show <base>:<file>` against the new text) |
| **S** | `pnpm verify` |
| **M** | `pnpm verify`, then review: Spec |
| **L** | M plus the Correctness reviewer; after the review fixes, `/simplify` (built-in skill; its review agents on Opus, briefed with the ticket's decisions as settled), then a Correctness re-check of the simplify diff alone; Playwright on the touched user journey |
| **Risk** | Adds the Correctness reviewer, whatever the size |

Before review, at any code size: `size.mjs` reports the comment share of added production lines; above 8%, the builder trims comments to CLAUDE.md "Taste" first.

A `/simplify` fix that changes fetching, caching or navigation is a behaviour change: prove it with the e2e spec for that journey before you keep it.

## Proof

- **Prove it works** on the real artifact: show the command you ran and its output. "Should work" and "it compiles" are not proof. A builder's reported `pnpm verify` output is proof for its `HEAD`; rerun it only after you change code yourself. The pre-push hook runs it again.
- **One unit at a time**: verify each unit before starting the next.
- **Independent verdict**: your own review, green tests and CI are not the review. If no reviewer can run, the gate stays closed; say so.
- **Root causes**: fix the cause, not the symptom.

## Retry cap

- Each failing gate gets **two** fix attempts. Attempt 2 escalates: `venuta-builder-lite` → `venuta-builder`, or `medium` → `high`.
- Then stop: what failed, what you tried, ➡️ suggested next step.
- A subagent that reports a blocker or a design question ends the attempt: ask the user rather than retrying.
- A run lost to an API or infrastructure error isn't an attempt: redispatch it.

## Model rules

- **Opus, medium** is the default for the session and for code. **High** for hard work or a retry.
- **Sonnet** only for narrow, simple, well-specified work. **Haiku** only for read-only work, never code.
- **xhigh** only when the user names it. **max** never. **Fable** never, unless the user asks for it.
