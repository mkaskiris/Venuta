---
name: venuta-retro
description: Retrospective on a Venuta session - propose improvements to the agent environment (checks, standards, skills, agents, pointers), each routed to its single home, and prune stale rules; applied only on the user's approval.
disable-model-invocation: true
argument-hint: "[session to review, default the current one]"
---

# Venuta retro

Improve the **environment** future runs work in, not the code. A retro both adds rules and cuts stale ones. Every change waits for the user's approval; nothing here edits a skill or agent on its own.

Run it once per Linear Project, when its last ticket merges (`venuta-deliver` runs it itself, once per batch), or sooner when the same failure shows up in two factory jobs or sessions; not after every ticket.

A mistake seen once gets no rule, unless a check catches it for free. A rule needs the mistake recurring: the same review rule on two PRs, or the same correction in two sessions.

1. **Load the style guide**: call the Skill tool with `mattpocock-skills:writing-for-agents`.
2. **Gather evidence**:
   - Stats, shown to the user first in the proposal: `node .claude/skills/venuta-retro/scripts/thread-stats.mjs [session id | --all]` (time, tokens and cost per Claude and Codex agent; `--all` adds up every session in the project folder, agents started through T3 included, which a single session id leaves out), `node .claude/skills/venuta-retro/scripts/pr-stats.mjs origin/main <PR branch>` (lines added by kind: prod, test, comments, docs; per branch when the session has several PRs) and the process docs' size, `git ls-files '.claude/skills/venuta-*/*.md' '.claude/agents/*.md' | xargs cat | wc -l`, against the last retro's.
   - The session: the current one, or a past one (`venuta-scout` searches `~/.claude/projects/` session logs and summarises the user's corrections, retries, failed gates and expensive tool calls).
   - Recurring review findings: `venuta-scout` reads the review on each PR since the last retro (the PR body's Review section, the review comment, and a factory PR's inline review comments) and groups findings that break the same rule, however each reviewer worded it.
   - Factory jobs since the last retro: `gh pr list --author app/venuta-agent --state all`. Read each PR's review verdict, merge-gate comment and Assumptions; an assumption the user overturned is a readiness miss ([tracker.md](../venuta-mode/tracker.md)), and a gate verdict the user overruled is a merge-policy candidate (`.machinist/merge-policy.md`).
3. **Find candidates**, each with evidence (a quote, a count, a failed command):
   - A mechanical mistake an automated check could catch.
   - A judgement call the review missed, or a review rule that keeps firing.
   - A term mix-up.
   - The wrong playbook, size, model or delegation.
   - Time lost finding something.
   - An expensive tool call, or information the agent couldn't reach.
4. **Classify each candidate**:
   - **Area**: it holds only when working in one library or one part of the code (TanStack Query, Better Auth, `apps/web/e2e`, a `packages/core` module).
   - **General**: it holds for any task (workflow, routing, gates, delegation, review).
5. **Route each candidate** to its single home; never to a learnings log:

   | Candidate | Home |
   |---|---|
   | Mechanical | A check that runs as code: Biome or dependency-cruiser rule, test, script, hook. Default here |
   | Area | That area's skill, `.claude/skills/venuta-<area>/SKILL.md` (e.g. `venuta-web-data`, `venuta-e2e`). Create one lazily. Its `description` names the paths or library that trigger it, and its body holds only Venuta-specific lessons, with a pointer to the library's own guidance |
   | General judgement call for review | The review axis it belongs to: `.claude/skills/venuta-review/correctness.md` or `spec.md` |
   | Domain term | `docs/CONTEXT.md` via `venuta-domain` |
   | Routing, size, model, gate | `.claude/skills/venuta-mode/` (`SKILL.md`, `gates.md`, a playbook) |
   | Agent behaviour | `.claude/agents/venuta-*.md`; model and effort only via `venuta-setup-models` |
   | Navigation | A one-line pointer in the doc the agent was already reading; `AGENTS.md` only as a last resort |

6. **Prune**: read, line by line, every skill, playbook and agent file the session loaded, plus the area skills for the areas it touched. Mark a line as a cut when it is:
   - **Stale**: it names a file, command, flag or behaviour that no longer exists. Check with Grep or by running it.
   - **A no-op**: the agent did the right thing without it, or ignored it with no harm.
   - **A duplicate**: the same meaning has another home; keep the single source of truth.
   - **Misplaced**: an area rule sitting in a general file, or the reverse; move it.

   Done when every file has cuts or is named as "no cuts".
7. **Propose**: both stats tables first, then the candidates in three groups, most severe first, one line each with the evidence, the home and the change: **General**, **Area**, **Cuts**. End with ➡️ which ones you'd apply. Wait for the user to choose.

   For a Linear Project, also post its total cost and the cost and time per ticket on the Project as a project update: transcripts get deleted, and PRs carry only line counts.
8. **Apply** the chosen ones, run `pnpm verify`, and commit as `chore(agents): <summary>` after the user confirms.
