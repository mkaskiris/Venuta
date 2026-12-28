# Bug fix

A reported defect, reproduced and fixed with runtime evidence.

1. **Reproduce** on the surface where it was reported. Load `diagnosing-bugs` and follow phases 1–2. Run the loop against `pnpm --filter @venuta/web dev`. Ask the user only when you can say why you cannot reach that surface.
2. **Find the mechanism**: `diagnosing-bugs` Phases 3–4. Confirm the cause before any fix. Then list every case that reaches the same symptom: each kind of viewer (signed out, guest, Buyer, Member) in each state, and each way in. Check each on the surface; all of them belong to this fix, and a case left out needs the user's yes.
3. **Design check**: if the fix changes an interface, schema, concurrency or `org_id` scoping, put the shape to the user with ➡️.
4. **Fix**: regression test first (`venuta-tdd`), then the fix.
5. **Verify** on the same surface: every case on the list passes, and the regression test went red before the fix and green after.
6. **Gate** per [gates.md](../gates.md). Security or data-integrity fixes always get an independent review, whatever the size.
7. **Ship** per [shipping.md](shipping.md), then **report**: PR link, what broke, root cause, fix, the failing and passing output.

**Focused-fix exception**: when the cause is already demonstrated and the fix is local, write the evidence down, make step 2's list of cases, and skip step 3.
