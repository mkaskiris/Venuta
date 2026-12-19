# Venuta review checklist

Apply the [impact policy](../.claude/skills/venuta-review/findings.md) from the default branch to every item below. On a re-review, restrict the checklist to the earlier blockers and regressions in the fix. Keep mandatory checks.

- **Spec:** check the diff against the ticket's acceptance criteria and Decisions with
  [`.claude/skills/venuta-review/spec.md`](../.claude/skills/venuta-review/spec.md).
- **Correctness:** hunt for defects with
  [`.claude/skills/venuta-review/correctness.md`](../.claude/skills/venuta-review/correctness.md):
  tenancy, data, time, concurrency, security, email caps.
- **Every surface:** walk AGENTS.md "Hit every surface" (roles, tenancy, reverse states, side
  effects, Paraglide text, docs) and flag the entries the change reaches but misses.
- **Duplicates:** `node .claude/skills/venuta-review/scripts/duplicates.mjs origin/HEAD` lists
  copy-pasted blocks the diff touches. Report only duplication with concrete impact.
- **Proof:** `pnpm verify` must pass on the branch; run it, don't trust the builder's notes.

Use the factory's `review.json`. Only blockers go in `findings`. Each `text` names the affected person, realistic trigger and likelihood, consequence, and the rule and its source. Put non-blocking advisories in `summary` only. Decide ambiguity after assessing impact. A blocker requiring a product decision is ambiguous. Respect intentional behaviour documented in Decisions or an ADR.
