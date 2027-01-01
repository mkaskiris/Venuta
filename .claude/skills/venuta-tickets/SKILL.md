---
name: venuta-tickets
description: Break a Venuta spec, plan or conversation into tracer-bullet tickets with blocking links, sized and routed, published to Linear.
disable-model-invocation: true
argument-hint: "[spec Project name or path]"
---

# Venuta tickets

1. **Gather**: work from the conversation, or fetch the spec Project the user passed (description and comments). If the code area is unfamiliar, map it. Look for a **prefactor** that makes the change easy; it becomes the first ticket. Then read the open tickets of every other Project: each one that touches the same flow is moved in, blocked by this work or built on, and the proposal says which.
2. **Slice vertically**: each ticket is a **tracer bullet**: a narrow but complete path through every layer (schema, `core`, oRPC, UI, tests), demoable on its own and sized for one fresh session. A slice you expect to pass the [PR limit](../venuta-mode/gates.md#size-and-risk) splits into thinner slices, each still crossing every layer.
   - **Schema first**: when the spec's Schema section isn't "None", ticket 1 builds exactly that schema (tables, migration, repository tests) and every other ticket is blocked by it. Its owner reviews the schema once; the slices on top don't change tables.
   - **Same code, one at a time**: two tickets that change the same flow (the same service, procedure or page), or that each add a migration, are never "in any order": one blocks the other, so each starts from the other's merged code. Built side by side, every merge breaks the PRs still waiting for review. Only tickets that share neither run in parallel.
   - **Several Projects**: work with more than one clear deliverable becomes one Project per deliverable, split by the area a person uses (buying, My tickets). Each Project is complete on its own: `venuta-deliver` can take it to done before any later one starts. It may depend on whole earlier Projects, and each ticket's blockers sit in its own Project or an earlier one. Propose each Project with what a person can do once it's done.
   - **Wide refactors** go expand → migrate callers → contract, each batch its own ticket blocked by the expand.
3. **Challenge** each slice and acceptance criterion with [Worth building](../venuta-mode/tracker.md#worth-building), even when the spec already settled it. List what fails above the breakdown, each with ➡️ cut, simplify or defer.
4. **Propose** the breakdown once, as a numbered list: title, blocked by, what it delivers, size, risk and expected production lines (per [gates.md](../venuta-mode/gates.md)), decisions and open questions. Each acceptance criterion names its test seam (unit, oRPC, route, e2e); walk the ticket's own actions in sequence (do A, then B) and check every criterion still holds. End with ➡️ "publish as is". Iterate until the user accepts.
5. **Publish** per [tracker.md](../venuta-mode/tracker.md), blockers first so links use real ids, each in its Project. Label a ticket `ready-for-agent` only when it passes the readiness check in [tracker.md](../venuta-mode/tracker.md). Leave the Project description untouched, unless step 2 split it: then each Project's description is the spec of its own part, and Linear's Project dependencies hold the order. Then give each Project that qualifies the project label `ready-for-agent` ([tracker.md](../venuta-mode/tracker.md)).

Ticket body: the template in [tracker.md](../venuta-mode/tracker.md).
