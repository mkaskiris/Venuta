# Tracker

Specs, tickets and wayfinder maps live in **Linear**, via the project MCP server `linear-venuta` (`.mcp.json`). Not the claude.ai Linear connector: that one points at another workspace.

- **Team:** `venuta`.
- **Agent-ready label:** `ready-for-agent`.
- **Blocking:** Linear's native "blocked by" relation.
- **Fallback** when Linear is unreachable: one Markdown file per issue under `.scratch/<feature-slug>/`, numbered `01-<slug>.md` in dependency order, with a `Blocked by:` line.
