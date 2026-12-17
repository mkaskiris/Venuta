# Refactor

A behaviour-preserving structural change. Split out any feature or bug fix.

1. **Pin behaviour** with a characterisation test or equivalence harness at the seam. Typecheck and lint are not a pin.
2. **Name the missing structure**: the reshape must delete branches or invalid states.
3. **Name the target shape**. Load `codebase-design` before choosing the interface and where to put the seam. If the change crosses a module boundary, agree it with the user with ➡️.
4. **Subtract first**: delete the code `pnpm knip` reports as unused in the area you are refactoring (any other removal needs the user's yes), then make the smallest change that reaches the target.
5. **Small steps**, each keeping the pin green. Mechanical edits go to `venuta-builder-lite`. Wide refactors run expand → migrate callers → contract.
6. **Prove** behaviour is unchanged: the pin and `pnpm verify` on the final tree.
7. **Keep it only if** it lowers reader load; otherwise revert and say so.
8. **Gate** per [gates.md](../gates.md), **ship** per [shipping.md](shipping.md), then **report**: PR link, what changed, the pin, the proof, what was reverted.
