---
name: venuta-health
description: Find defects in Venuta code that already merged, in one module or the whole repo - confirmed by reading or running, ranked, and fixed or ticketed only on the user's choice.
disable-model-invocation: true
argument-hint: "[module, e.g. event; default the whole repo]"
---

# Venuta health

Look for what is **wrong** in merged code, whatever its age. Code that works but is badly shaped goes to `/mattpocock-skills:improve-codebase-architecture` instead: collect it in one closing line.

The checklist is the Areas section of [`.machinist/audit.md`](../../../.machinist/audit.md), shared with the factory's weekly audit. Add an area there, never here.

1. **Scope**: a module is its slice through every layer: `packages/core/src/<module>`, `packages/db/src/<module>`, `apps/web/src/modules/<module>` and the routes that render it. For the whole repo, take the modules one at a time, largest first, finishing steps 2 and 3 for each before the next.
2. **Sweep**: read the checklist, the ADRs it cites and `docs/CONTEXT.md`, then run `node .claude/skills/venuta-review/scripts/duplicates.mjs` with no argument and keep the blocks in scope. Take one area at a time across the slice. Start from the entry points (oRPC procedures, webhooks, auth hooks, loaders) and follow each write path and list read down to its SQL. Done when every area has either suspects or the paths you read to clear it.
3. **Confirm** each suspect: name the caller, the input or interleaving, and the wrong result, and look for the lock, constraint or caller that already prevents it. An existing test that asserts the behaviour makes it a decision: drop it. When reading can't settle it, run a throwaway integration test that asserts the wrong result, then delete it. Then look for the same cause everywhere else; one cause is one finding. Drop what you can't confirm, and what fails [Worth building](../venuta-mode/tracker.md#worth-building).
4. **Check what is known**: search open `VEN` issues for each finding, and cite the ticket instead of reporting it twice.
5. **Report** one list, most severe first: what a person would see go wrong, `path:line`, the root cause, every place that shares it, and the size of the fix. Then one line per area found clean, naming what was read, and anything in scope left unread. End with ➡️ which to fix now, ticket or drop. The code stays unchanged until the user picks.
6. **Act** on the picks: a fix follows [bug-fix.md](../venuta-mode/playbooks/bug-fix.md), a ticket follows [tracker.md](../venuta-mode/tracker.md).
