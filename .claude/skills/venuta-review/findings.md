# Findings format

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
      "issue": "Query returns registrations from every org.",
      "cause": "The repository takes no orgId, so callers can't scope it.",
      "fix": "Make orgId a required parameter of the repository function.",
      "preExisting": false
    }
  ]
}
```

- **severity**: `P0` must fix before merge (data loss, cross-org leak, security, crash on the main path); `P1` should fix (wrong behaviour, broken rule); `P2` fix if straightforward; `P3` judgement call or nit.
- **confidence**: `50` plausible but unconfirmed; `75` confirmed by reading the code; `100` demonstrated (a command shows it).
- **quote**: the line, verbatim from the diff. No quote caps confidence at 50.
- **rule**: the documented rule or the spec line, cited by file. Smells cite `smell: <name>`.
- **cause**: why the design let this happen, one level below the symptom.
- **fix**: the change at the cause: the shared seam every caller passes through, so the same bug can't recur at another call site.
- **preExisting**: true when the problem was already there before this diff.

Leave out: anything Biome, tsc or dependency-cruiser already enforces (run `pnpm verify` instead), formatting and naming taste with no rule behind it, speculative "might be a problem someday", code a comment or ADR marks as intentional. An empty `findings` array is a valid review.
