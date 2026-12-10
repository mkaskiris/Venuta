# Axis: Spec

Does the diff do what the ticket or spec asked, and only that?

Read the spec and its acceptance criteria first, then the diff (`git diff <fixed point>...HEAD`, `git log <fixed point>..HEAD`). Report:

- **Missing or partial**: a requirement or acceptance criterion the diff does not meet. P1, or P0 if it's the core of the ticket.
- **Wrong**: looks implemented, but the behaviour differs from what the spec says. P1.
- **Unasked**: behaviour nobody asked for (scope creep). P2, or P1 when it changes data, permissions or a public contract.
- **Untested**: an acceptance criterion with no test proving it. P2.
- **Unshown**: an acceptance criterion a person can see in the browser with no e2e `shot()` that shows it ([venuta-e2e](../venuta-e2e/SKILL.md)). P2.

`rule` quotes the spec line. Run the relevant tests to raise confidence to 100. Output: [findings.md](findings.md).
