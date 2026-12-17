---
name: venuta-spec
description: Turn the current conversation into a Venuta spec and publish it to Linear. Synthesis, not an interview.
disable-model-invocation: true
---

# Venuta spec

Synthesise what's already been discussed; don't interview.

1. **Ground it**: if the area is unfamiliar, `venuta-scout` maps the current code and prior art. Use `docs/CONTEXT.md` terms and respect `docs/adr/`.
2. **Seams**: propose the test seams in one question with ➡️ (highest existing seam first; fewer is better). See `venuta-tdd`.
3. **Write** the spec with the template below and publish it per [tracker.md](../venuta-mode/tracker.md) as a Project: the spec is its description. Report the link.

```md
## Problem
The user's problem, from their perspective.

## Solution
The solution, from the user's perspective.

## User stories
Numbered, "As a <actor>, I want <feature>, so that <benefit>". Cover every behaviour the solution needs; skip restatements.

## Decisions
Modules touched, interfaces, API contracts, notable interactions. No file paths or code; a prototype snippet only when it states a decision (type shape, state machine) more precisely than prose.

## Schema
Every new or changed table: its columns with type, nullability and default, keys and foreign keys, `org_id`, and unique constraints. Settled here, so builders never decide a column. "None" when no table changes.

## Risk
Tenancy (`org_id`), migrations, auth, payments: which apply and how. Any of them adds the Correctness review ([gates.md](../venuta-mode/gates.md)). Note any time-zone handling too; it adds no review by itself.

## Testing
Seams under test with their pyramid level, and prior art to copy.

## Out of scope
What this spec deliberately leaves out.
```
