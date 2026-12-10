# Tracker

Specs, tickets and wayfinder maps live in **Linear**, via the project MCP server `linear-venuta` (`.mcp.json`). Not the claude.ai Linear connector: that one points at another workspace.

- **Team:** `venuta`.
- **Specs are Projects:** the spec is the Project description and its tickets live in the Project. Mark it Completed when its last ticket closes. Follow-ups the spec ruled out of scope stay outside it.
- **Labels:** `ready-for-agent`, agent-ready. `audit`, filed by the factory's weekly audit (`.machinist/audit.md`): triage it by adding `ready-for-agent` (and moving it to Todo) or cancelling it.
- **Statuses:** Linear's GitHub integration moves the ticket when its PR opens and merges, and attaches the PR link; otherwise agents set one status: a ticket that passes the readiness check goes from Backlog to Todo when it gets `ready-for-agent`, even while it is still blocked. Backlog holds only unrefined tickets we may do some day. A ticket that ships no PR, such as a spike, is marked Done once its findings comment is posted.
- **Blocking:** Linear's native "blocked by" relation.
- **Every ticket** uses the body below, whether `venuta-tickets` made it or it was filed mid-thread (a follow-up, a review finding, a retro item). Fill Decisions with what the conversation settled, and Open questions with what it didn't; the thread that picks the ticket up starts from both.
- **Delegating** to the factory (the `Venuta Factory` app, which reads only the title and description, and asks nothing while it builds) waits until every blocker is Done, since the factory ignores "blocked by".
- **Readiness**, before a ticket gets `ready-for-agent`:
  - Open questions is "None": answer each fork with the user and move it into Decisions.
  - Every column the ticket needs exists or is built by a schema ticket that blocks it; it never decides one.
  - Each acceptance criterion names its seam and can be checked from the description alone.
  - It needs no change under `.github/workflows/`: GitHub refuses the factory's push. That part goes to an interactive session.
  - It is one thin vertical slice: the fewest new moving parts (a table, an outside API call, a webhook event, a page, an email) that give a person a path they can use end to end. More than about three new parts means the story becomes a parent issue with one sub-issue per slice.
  - No other open ticket changes the same flow or adds a migration, unless one blocks the other.
  - Decisions settled in comments are copied into the description: the factory never reads comments.

## Ticket body

```md
## What to build
The end-to-end behaviour, from the user's perspective.

## Acceptance criteria
- [ ] ... (seam: unit | oRPC | route | e2e)

## Decisions
Settled choices and why: data shape, library default or custom behaviour, reverse states, which roles may act.

## Open questions
Forks still to settle, each with a suggested answer. "None" when everything is settled.

## Size and builder
M · venuta-builder · risk: tenancy
```

No file paths or code snippets: they go stale.
