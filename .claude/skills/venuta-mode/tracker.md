# Tracker

Specs, tickets and wayfinder maps live in **Linear**, via the Linear MCP.

- **Team:** unset. On first use, list teams, ask the user with ➡️ a suggestion, and write the answer on this line.
- **Agent-ready label:** `ready-for-agent`.
- **Blocking:** Linear's native "blocked by" relation.
- **Fallback** when Linear is unreachable: one Markdown file per issue under `.scratch/<feature-slug>/`, numbered `01-<slug>.md` in dependency order, with a `Blocked by:` line.
