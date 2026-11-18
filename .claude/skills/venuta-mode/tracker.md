# Tracker

Specs, tickets and wayfinder maps live in **Linear**, via the project MCP server `linear-venuta` (`.mcp.json`). Not the claude.ai Linear connector: that one points at another workspace.

- **Team:** `venuta`.
- **Specs are Projects:** the spec is the Project description and its tickets live in the Project. Mark it Completed when its last ticket closes. Follow-ups the spec ruled out of scope stay outside it.
- **Agent-ready label:** `ready-for-agent`.
- **Statuses:** Linear's GitHub integration moves the ticket when its PR opens and merges, and attaches the PR link; agents leave statuses alone.
- **Blocking:** Linear's native "blocked by" relation.
- **Fallback** when Linear is unreachable: one Markdown file per issue under `.scratch/<feature-slug>/`, numbered `01-<slug>.md` in dependency order, with a `Blocked by:` line.
