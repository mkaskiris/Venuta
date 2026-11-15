---
name: venuta-retro
description: Retrospective on a Venuta session - propose improvements to the agent environment (checks, standards, skills, agents, pointers), each routed to its single home, applied only on the user's approval.
disable-model-invocation: true
argument-hint: "[session to review, default the current one]"
---

# Venuta retro

Improve the **environment** future runs work in, not the code. Every change waits for the user's approval; nothing here edits a skill or agent on its own.

1. **Load the style guide**: call the Skill tool with `writing-for-agents`.
2. **Gather evidence**:
   - The session: the current one, or a past one (`venuta-scout` searches `~/.claude/projects/` session logs and summarises the user's corrections, retries, failed gates and expensive tool calls).
   - Recurring review findings: `node .claude/skills/venuta-retro/scripts/review-stats.mjs`.
3. **Find candidates**, each with evidence (a quote, a count, a failed command):
   - A mechanical mistake an automated check could catch.
   - A judgement call the review missed, or a review rule that keeps firing.
   - A term mix-up.
   - The wrong playbook, size, model or delegation.
   - Time lost finding something.
   - An instruction that changed nothing, or that went stale: **prune** it.
   - An expensive tool call, or information the agent couldn't reach.
4. **Route each candidate** to its single home; never to a learnings log:

   | Candidate | Home |
   |---|---|
   | Mechanical | A check that runs as code: Biome or dependency-cruiser rule, test, script, hook. Default here |
   | Judgement call for review | `CODING_STANDARDS.md` (create lazily; the Standards reviewer reads it, builders don't carry it) |
   | Domain term | `docs/CONTEXT.md` via `venuta-domain` |
   | Routing, size, model, gate | `.claude/skills/venuta-mode/` (`SKILL.md`, `gates.md`, a playbook) |
   | Agent behaviour | `.claude/agents/venuta-*.md`; model and effort only via `venuta-setup-models` |
   | Navigation | A one-line pointer in the doc the agent was already reading; `CLAUDE.md` only as a last resort |

5. **Propose** them most severe first, one line each: the evidence, the home, the change. End with ➡️ which ones you'd apply. Wait for the user to choose.
6. **Apply** the chosen ones, run `pnpm verify`, and commit as `chore(agents): <summary>` after the user confirms.
