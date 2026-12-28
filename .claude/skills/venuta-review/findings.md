# Findings format

## Impact

Apply this policy on every axis, regardless of model. Before pursuing an edge case, identify who can trigger it today, how likely it is in supported use, and the concrete consequence. Put all three in each blocking issue. A reproduction establishes confidence, not priority.

- **Block** credible data loss, incorrect payments, security or tenant isolation failures even when rare (include deliberate misuse). Also block broken everyday workflows, failing mandatory checks, unmet explicit requirements (an acceptance criterion missed in an ordinary state, such as a pending Order, counts), a regression from the base branch that you confirmed people meet in ordinary use, however recoverable, and a bug fix that leaves its symptom reachable another way in ordinary use, even when the ticket names only one case.
- **Advise** on plausible but uncommon failures with meaningful, recoverable impact. Report them once without requesting changes.
- **Omit** contrived timing or scale with no credible impact, harmless quirks, speculative future needs and style preferences. A copied check alone is no reason to request changes.
- **Re-review** only the earlier blockers and regressions introduced by the fixes. Check the patch since the reviewed revision and relevant callers. Keep required checks and report any unresolved blocker, even if its line didn't change. Don't reopen unrelated parts of the branch.

## Output

Every reviewer returns exactly one fenced `json` block, and nothing else:

```json
{
  "axis": "correctness",
  "findings": [
    {
      "severity": "P1",
      "confidence": 75,
      "file": "packages/core/src/events/register.ts",
      "line": 42,
      "quote": "const rows = await db.select().from(registrations)",
      "rule": "AGENTS.md: every query on a tenant-owned table is scoped by org_id",
      "issue": "Any Member opening the attendee list sees registrations from every Org on every visit.",
      "cause": "The repository takes no orgId, so callers can't scope it.",
      "fix": "Make orgId a required parameter of the repository function.",
      "preExisting": false
    }
  ]
}
```

- **severity**: `P0` critical blocker, `P1` other blocker, `P2` non-blocking advisory. Omit nits.
- **confidence**: `50` plausible but unconfirmed; `75` confirmed by reading the code; `100` demonstrated (a command shows it).
- **quote**: the line, verbatim from the diff. No quote caps confidence at 50.
- **rule**: the documented rule or the spec line, cited by file. Smells cite `smell: <name>`.
- **cause**: why the design let this happen, one level below the symptom.
- **fix**: the change at the cause: the shared seam every caller passes through, so the same bug can't recur at another call site.
- **preExisting**: true when the problem was already there before this diff.

Leave out: anything Biome, tsc or dependency-cruiser already enforces (run `pnpm verify` instead), formatting and naming taste with no rule behind it, speculative "might be a problem someday", code a comment or ADR marks as intentional. An empty `findings` array is a valid review.
