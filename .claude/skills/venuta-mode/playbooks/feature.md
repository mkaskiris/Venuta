# Feature

New or changed behaviour from a ticket or spec.

1. **Load the ticket**: `git fetch`, then check out the ticket branch from `origin/main` in the current checkout (or rebase it onto `origin/main`). A worktree is only for changes running in parallel. Fetch the ticket via [tracker.md](../tracker.md) with its relations, state its title, size it. A "blocked by" ticket that isn't done ends this step: tell the user and offer the blocker instead.
2. **Map the area**: `venuta-scout` reports the affected files, existing seams and prior art (skip for S).
3. **Design brief**: one message, then build without stopping. Start from the ticket's Decisions (settled; don't re-ask) and Open questions. Name the data shape and seams yourself. Take each tool from `docs/STACK.md`, not from prior art; prior art may predate the choice. List every fork still open, each contested shape or change to an interface, schema or `org_id` scoping, numbered, each with ➡️ your answer, and wait for one reply. A fork between adding a dependency and writing the code ourselves states the hand-written size in lines and its traps. Write the answers into the ticket's Decisions. For a risk area (auth, payments, tenancy, migrations) that uses a library, first write down the library's default flow, read from its source in `node_modules`, and prefer it. Custom behaviour on top needs the user's sign-off, stating the threat or need it addresses and why the library's default differs, from its source (including how its sibling flows handle the same case). Check a risk-area shape against [correctness.md](../../venuta-review/correctness.md) before proposing it: the review will.
4. **Build**: one builder per ticket (tier per the delegate table), briefed with the ticket, data shape, agreed seams, and "done = acceptance criteria met, `pnpm verify` green". It builds test-first with `venuta-tdd`.
5. **Read the diff** yourself; confirm it matches the brief and nothing else.
6. **Commit** small, ordered local commits with Conventional Commit titles, so the gate and reviewers run on `HEAD`.
7. **Gate** per [gates.md](../gates.md) at the measured size; fixes land as further commits.
8. **Ship** per [shipping.md](shipping.md), then **report**: PR link, what was built, the choices and why, gate results, open decisions.
