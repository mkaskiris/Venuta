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

**PR limit**: about 400 added production lines; tests, docs and translations don't count (`node .claude/skills/venuta-retro/scripts/pr-stats.mjs` counts them apart). Work expected to pass it is [split](tracker.md) before it is built.

Plan with your judgement; before gating, measure with `node .claude/skills/venuta-mode/scripts/size.mjs [base]` and gate at the larger size and every risk either of you found.

## Checks

| Size | Checks |
|---|---|
| **docs** | `pnpm check:links`; when content is cut, one review also checks that nothing agent-relevant was lost (`git show <base>:<file>` against the new text) |
| **S**, **M** | `pnpm verify`, then one review covering Spec and Correctness |
| **L** | `pnpm verify`, then separate Spec and Correctness reviewers; after the review fixes, `/simplify` (built-in skill; its review agents on Opus, briefed with the ticket's settled decisions and the [review impact policy](../venuta-review/findings.md)), then a Correctness re-check of the simplify diff alone |
| **Risk** | Separate Spec and Correctness reviewers, whatever the size |

The [venuta-review](../venuta-review/SKILL.md) procedure runs the reviews. A change the review accepted then goes through the [merge gate](#merge-gate). Docs that needed no review skip it: label the PR `merge-gate:human-review` and leave the merge to the user.

Before review, at any code size: `size.mjs` reports the comment share of added production lines; above 8% (from 30 added lines), trim comments to AGENTS.md "Taste" first.

## Proof

- **Prove it works** on the real artifact: show the command you ran and its output. "Should work" and "it compiles" are not proof. The pre-push hook runs `pnpm verify` again.
- **One unit at a time**: verify each unit before starting the next.
- **Independent verdict**: your own review, green tests and CI are not the review. If no reviewer can run, the gate stays closed; say so.

## Merge gate

Judges the final `HEAD`, once the review has accepted it. Paths under `venuta-factory` mean the checkout beside this repo's main one.

1. Dispatch the `venuta-merge-gate` assignment, per the [dispatch rules](orchestrating.md#dispatch). Its only role brief is `venuta-factory/factory/agents/merge-gate.md`: it judges `git diff origin/main...HEAD` by `git show origin/main:.machinist/merge-policy.md`, so a branch can't loosen its own gate. Its control directory is `.claude/tmp/merge-gate/`, and `merge-gate.json` there is the one file it writes.
2. Check the **tripwires** yourself. A workflow file, a migration or a newly skipped test always needs a human, whatever the subagent decided. Then hold the diff against each "Require human review" item of the policy: when you find one the gate missed, the outcome is `human-review`, and the PR names the item.
3. The outcome sets the PR's label and what happens next:

| Outcome | Label | Next |
|---|---|---|
| Approved, no tripwire | `merge-gate:auto-merge` | You squash-merge it when CI passes |
| The gate, or your own check, asks for a human | `merge-gate:human-review` | The user [approves](playbooks/shipping.md) |
| A tripwire | `merge-gate:tripwire` | The user [approves](playbooks/shipping.md) |
| The review still wants changes | `merge-gate:revision-needed` | Stop and ask |

If the gate can't run, treat it as `human-review` and say so.

## Retry cap

- Each failing gate gets **two** fix attempts, each followed by a re-review of the fix only. The second needs a different hypothesis from the first.
- Then stop: what failed, what you tried, ➡️ suggested next step.

## Model rules

- The user's explicit choice of model takes precedence over the [interactive assignments](models.json).
- T3 delegates do not inherit Claude's tool allowlist. T3 relies on the scout to follow the read-only instruction. State it in the brief and check the working tree before and after scouting. Reviewers may write only their assigned findings file. If isolation is required, use an enforced read-only environment or keep the investigation local.
- **Sonnet** only for narrow, simple, well-specified work. **Haiku** only for read-only work, never code.
- **xhigh** only when the user names it. **max** never. **Fable** never, unless the user asks for it.
