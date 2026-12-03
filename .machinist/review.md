# Venuta review checklist

The factory's reviewer reads this from `main` and applies it on top of its own steps.

- **Spec:** check the diff against the ticket's acceptance criteria and Decisions with
  [`.claude/skills/venuta-review/spec.md`](../.claude/skills/venuta-review/spec.md).
- **Correctness:** hunt for defects with
  [`.claude/skills/venuta-review/correctness.md`](../.claude/skills/venuta-review/correctness.md):
  tenancy, data, time, concurrency, security, email caps.
- **Every surface:** walk CLAUDE.md "Hit every surface" (roles, tenancy, reverse states, side
  effects, Paraglide text, docs) and flag the entries the change reaches but misses.
- **Duplicates:** `node .claude/skills/venuta-review/scripts/duplicates.mjs origin/HEAD` lists
  copy-pasted blocks the diff touches. A copied rule, query or check is a finding (the copies
  drift apart); look-alike markup isn't.
- **Proof:** `pnpm verify` must pass on the branch; run it, don't trust the builder's notes.

Those files ask for their own findings format; write findings in the factory's
`review.json` instead, each `text` starting with `[rule: <the rule it breaks, cited by file>]`
(`[rule: smell: duplicated logic]` for a duplicate), so recurring mistakes can be counted. A missing acceptance criterion, a defect, a missed surface or a red
`pnpm verify` is unambiguous. A finding that needs a product decision, or one an ADR or the
ticket's Decisions say is intended, is ambiguous or not a finding.
