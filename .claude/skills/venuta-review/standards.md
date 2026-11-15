# Axis: Standards

Does the diff follow this repo's documented standards?

**Sources**, read in full: `CLAUDE.md`, `docs/CONTEXT.md` (terms in code, tests and titles), every file in `docs/adr/`, and any `CODING_STANDARDS.md` or `CONTRIBUTING.md`. A documented rule always wins over the smell baseline below.

**Smell baseline** (Fowler). Always a judgement call: severity P2 or P3, `rule: "smell: <name>"`.

- **Mysterious Name**: the name doesn't reveal what it does. → rename.
- **Duplicated Code**: the same logic in several hunks. → extract it.
- **Feature Envy**: reaches into another object's data more than its own. → move it there.
- **Data Clumps**: the same fields travel together. → give them a type.
- **Primitive Obsession**: a string or number standing in for a domain concept. → its own type.
- **Repeated Switches**: the same switch on the same type in several places. → one map or polymorphism.
- **Shotgun Surgery**: one change forces scattered edits. → gather it into one module.
- **Speculative Generality**: abstraction the spec doesn't need. → inline it.
- **Middle Man**: a function that only delegates. → call the target directly.

**Tests** are code too: flag tests that check implementation details, duplicate another test, or should be one parameterised test (rules in `.claude/skills/venuta-tdd/SKILL.md`).

Diff: `git diff <fixed point>...HEAD`. Output: [findings.md](findings.md).
