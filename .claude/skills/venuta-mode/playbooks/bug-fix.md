# Bug fix

A reported defect, reproduced and fixed with runtime evidence.

1. **Reproduce** on the surface where it was reported, following the global `mattpocock-skills:diagnosing-bugs` skill, Phases 1–2; the loop runs against `pnpm --filter @venuta/web dev`, and `venuta-scout` runs it and reads logs while you reason. Ask the user only when you can say why you cannot reach that surface.
2. **Find the mechanism**: `diagnosing-bugs` Phases 3–4. Confirm the cause before any fix.
3. **Design check**: if the fix changes an interface, schema, concurrency or `org_id` scoping, put the shape to the user with ➡️.
4. **Fix**: regression test first (`venuta-tdd`), then the fix. A known-cause fix in one or two files goes to `venuta-builder-lite`; everything else to `venuta-builder`.
5. **Verify** on the same surface: the original repro passes, and the regression test went red before the fix and green after.
6. **Gate** per [gates.md](../gates.md). Security or data-integrity fixes always get an independent review, whatever the size.
7. **Ship** per [shipping.md](shipping.md), then **report**: PR link, what broke, root cause, fix, the failing and passing output.

**Focused-fix exception**: when the cause is already demonstrated and the fix is local, skip steps 2–3, but write the evidence down first.
