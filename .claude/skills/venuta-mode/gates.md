# Gates

## Size

| Size | Rule |
|---|---|
| **docs** | Only Markdown, or code edits that change nothing but comments |
| **S** | ≤ 2 files, ≤ 100 changed lines, no risk area |
| **M** | One ticket that is neither S nor L |
| **L** | > 10 files or > 400 lines, several tickets, or any **risk area**: migrations or schema (`packages/db`), auth, payments, tenancy (`org_id`), `.github/` |

Plan with your judgement; before gating, measure with `node .claude/skills/venuta-mode/scripts/size.mjs [base]` and gate at the larger of the two.

## Checks by size

| Size | Checks |
|---|---|
| **docs** | `pnpm check:links`; when content is cut, one Spec reviewer checks that nothing agent-relevant was lost (`git show <base>:<file>` against the new text) |
| **S** | `pnpm verify` |
| **M** | `/simplify` (built-in skill), then `pnpm verify`, then review: Standards + Spec |
| **L** | M, plus the Correctness reviewer, plus Playwright on the touched user journey |

No Playwright setup yet? Report the gap; scaffold it only when the user asks.

A `/simplify` fix that changes fetching, caching or navigation is a behaviour change: prove it with the e2e spec for that journey before you keep it.

## Proof

- **Prove it works** on the real artifact: show the command you ran and its output. "Should work" and "it compiles" are not proof.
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
