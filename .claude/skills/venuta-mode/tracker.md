# Tracker

Specs, tickets and wayfinder maps live in **Linear**, via the project MCP server `linear-venuta` (`.mcp.json`). Not the claude.ai Linear connector: that one points at another workspace.

- **Team:** `venuta`.
- **Specs are Projects:** the spec is the Project description and its tickets live in the Project. Mark it Completed when its last ticket closes and the user has answered its findings. Follow-ups the spec ruled out of scope stay outside it.
- **Labels:** `ready-for-agent`, agent-ready. `audit`, filed by the factory's weekly audit (`.machinist/audit.md`): triage it by adding `ready-for-agent` (and moving it to Todo) or cancelling it.
- **Ready Projects** carry the project label `ready-for-agent`: the description is a spec and every open ticket has `ready-for-agent`. Take it off when a ticket without the label joins. `/venuta-deliver` moves the Project to In Progress when it starts, so a labelled Project still in Backlog is refined and not started. As with tickets, it may still be blocked.
- **Statuses:** Linear's GitHub integration moves the ticket when its PR opens and merges, and attaches the PR link; otherwise agents set one status: a ticket that passes the readiness check goes from Backlog to Todo when it gets `ready-for-agent`, even while it is still blocked. Backlog holds only unrefined tickets we may do some day. A ticket that ships no PR, such as a spike, is marked Done once its findings comment is posted.
- **Bugs found along the way** get the `Bug` label. A bug ticket names its root cause and every other place that shares it, and fixes it at the source. One found while a Project is being built **joins** that Project only when it blocks one of its tickets, keeps failing CI, or does real harm: lost data, wrong payments, a security hole or a wrong Check-in. It then gets `ready-for-agent` and Todo, and a running `/venuta-deliver` batch takes it from there; ask the user only when it has an open question. Every other one waits, without a ticket, on the Project's list of [findings](../venuta-deliver/SKILL.md#findings), where the user picks what to do once the planned tickets are Done. In a batch, report it to the orchestrator; without one, add it to the Project's "Findings" document yourself. One found outside any Project gets no Project, and leaves Backlog once its open questions are settled with the user. One that fails [Worth building](#worth-building) gets no ticket; tell the user why.
- **Blocking:** Linear's native "blocked by" relation.
- **Splitting a ticket** into several PRs, once the user agrees: it becomes the parent, with one sub-issue per PR, each ready on its own (body, size, labels, Project) and blocked by the one before. What the parent blocked waits for the parent.
  - Each sub-issue gets its own thread, because T3 settles a thread when its PR merges. The thread that proposed the split builds the first one; the next starts once that is merged.
  - Name the branch and the PR after the sub-issue. Linear moves every ticket they name, so the parent's id there would mark it Done at the first merge.
  - The parent is Done when its last sub-issue is; set it if Linear hasn't.
- **Every ticket** uses the body below, whether `venuta-tickets` made it or it was filed mid-thread (a follow-up, a review finding, a retro item). Fill Decisions with what the conversation settled, and Open questions with what it didn't; the thread that picks the ticket up starts from both.
- **Delegating** to the factory (the `Venuta Factory` app, which reads only the title and description, and asks nothing while it builds) waits until every blocker is Done, since the factory ignores "blocked by".
- **Readiness**, before a ticket gets `ready-for-agent`:
  - It passes [Worth building](#worth-building), and its What to build says who needs it and what goes wrong without it.
  - Open questions is "None": answer each fork with the user and move it into Decisions.
  - Every column the ticket needs exists or is built by a schema ticket that blocks it; it never decides one.
  - Each acceptance criterion names its seam and can be checked from the description alone.
  - It needs no change under `.github/workflows/`: GitHub refuses the factory's push. That part goes to an interactive session.
  - It fits the [PR limit](gates.md#size-and-risk).
  - It is one thin vertical slice: the fewest new moving parts (a table, an outside API call, a webhook event, a page, an email) that give a person a path they can use end to end. More than about three new parts means the story becomes a parent issue with one sub-issue per slice.
  - A dozen screenshots would show a reviewer all of it, or the user has already approved the design it follows. Otherwise, split it.
  - No other open ticket changes the same flow or adds a migration, unless one blocks the other.
  - Decisions settled in comments are copied into the description: the factory never reads comments.

## Worth building

Run this on every story, and on every rule that blocks, limits or forces a step on someone, before it becomes a ticket. An edge case it rules out gets no acceptance criterion.

- **Who hits it, and how often?** Name the person and the ordinary moment it happens in. "Two things in the same second" is not an ordinary moment.
- **What goes wrong without it?** If they can simply retry or fix it themselves, leave it out. Lost data, wrong payments, security and cross-Org leaks count even when rare.
- **Does the rule survive a bad day?** Walk it through at real scale and under pressure. "Undo every Check-in before cancelling" fails when a flood closes the venue an hour before the start and 200 people are already inside.
- **Would less do?** Try nothing, then a warning, then a block. Block only what can't be put right afterwards.
- **Why now?** Name what is unusable without it. Otherwise it goes to Backlog.

A story or rule that fails is put to the user with ➡️ cut, simplify or defer; never drop it silently.

## Ticket body

```md
## What to build
The end-to-end behaviour, from the user's perspective: who needs it, and what goes wrong without it.

## Acceptance criteria
- [ ] ... (seam: unit | oRPC | route | e2e)

## Decisions
Settled choices and why: data shape, library default or custom behaviour, reverse states, which roles may act.

## Open questions
Forks still to settle, each with a suggested answer. "None" when everything is settled.

## Size
M · risk: tenancy
```

No file paths or code snippets: they go stale.
