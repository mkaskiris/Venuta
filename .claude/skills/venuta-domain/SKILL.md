---
name: venuta-domain
description: Sharpen Venuta's domain model while designing. Use when a domain term is fuzzy, conflicts with docs/CONTEXT.md or the code, an open question there gets resolved, or a hard-to-reverse decision needs an ADR.
---

# Venuta domain

The active discipline of keeping `docs/CONTEXT.md` (the glossary) and `docs/adr/` true as decisions settle. Merely reading `CONTEXT.md` for vocabulary is not this skill.

## While designing

- **Challenge conflicts**: when a term clashes with `CONTEXT.md`, say so at once: "CONTEXT.md defines Registration as X; you seem to mean Y. Which?"
- **Sharpen fuzzy words**: propose one canonical term ("attendee" → Person with a Registration?).
- **Probe with scenarios**: invent concrete edge cases that force a boundary (a free event, a Person in two Orgs, a cancelled Session).
- **Check the code**: when the user states how something works, check the code agrees and surface contradictions.

## Write it down at once

- **CONTEXT.md**: add or update the row in its table when a term settles. Move a resolved open question into the table. Glossary only: no implementation detail.
- **ADR**: offer one only when the decision is hard to reverse, surprising without context, and a real trade-off. File `docs/adr/NNNN-slug.md` (next number, create the folder lazily):

  ```md
  # <Short title of the decision>

  Status: accepted YYYY-MM-DD (VEN-NN)

  <1–3 sentences: the context, what we decided, and why.>
  ```

  When a later ticket changes it, rewrite the affected text and append ` · amended YYYY-MM-DD (VEN-NN)` to the Status line; `pnpm check:adr` checks the format.
  Add `Considered options` or `Consequences` sections only when they carry real information.
