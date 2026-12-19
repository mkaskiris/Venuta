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
| **L** | M plus the Correctness reviewer; after the review fixes, `/simplify` (built-in skill; its review agents on Opus, briefed with the ticket's settled decisions and the [review impact policy](../venuta-review/findings.md)), then a Correctness re-check of the simplify diff alone |
| **Risk** | Adds the Correctness reviewer, whatever the size |

Before review, at any code size: `size.mjs` reports the comment share of added production lines; above 8% (from 30 added lines), the builder trims comments to AGENTS.md "Taste" first.

## Proof

- **Prove it works** on the real artifact: show the command you ran and its output. "Should work" and "it compiles" are not proof. A builder's reported `pnpm verify` output is proof for its `HEAD`; rerun it only after you change code yourself. The pre-push hook runs it again.
- **One unit at a time**: verify each unit before starting the next.
- **Independent verdict**: your own review, green tests and CI are not the review. If no reviewer can run, the gate stays closed; say so.

## Retry cap

- Each failing gate gets **two** fix attempts. On attempt 2 promote `venuta-builder-lite` to `venuta-builder`, or raise low or medium effort to high. If already at high or above, keep the assigned model and effort. Give a fresh agent the failed check, the first fix and the evidence it missed. Require a different hypothesis before editing.
- Then stop: what failed, what you tried, ➡️ suggested next step.
- A subagent that reports a blocker or a design question ends the attempt: ask the user rather than retrying.
- A run lost to an API or infrastructure error isn't an attempt: redispatch it.

## Model rules

- Use the [interactive assignments](models.json) for planning, delegation and review. An explicit user choice takes precedence.
- T3 delegates do not inherit Claude's tool allowlist. T3 relies on the scout to follow the read-only instruction. State it in the brief and check the working tree before and after scouting. Reviewers may write only their assigned findings file. If isolation is required, use an enforced read-only environment or keep the investigation local.
- **Sonnet** only for narrow, simple, well-specified work. **Haiku** only for read-only work, never code.
- **xhigh** only when the user names it. **max** never. **Fable** never, unless the user asks for it.
