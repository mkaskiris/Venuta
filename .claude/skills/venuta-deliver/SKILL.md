---
name: venuta-deliver
description: Take a refined Linear Project, or a list of ready tickets, to done - one T3 thread per ticket, in blocking order, each merging its own PR.
disable-model-invocation: true
argument-hint: <Project name or id, or ticket ids such as 155 156 159>
---

# Venuta deliver

This thread becomes the **orchestrator** of a **batch**: every open ticket of the Project the user named, or exactly the tickets they listed (`155` means VEN-155). It launches ticket threads, checks their merges and carries notes between them. Ticket threads write, review and merge the code. This skill is the whole job, so leave `venuta-mode` to them.

State lives in Linear, GitHub and T3, never only in this thread. Running the skill again on a half-done batch resumes it: send every ticket thread still running this thread's id as its new orchestrator, then carry on at the loop.

## Thread group

Every thread of the batch sits in one T3 **group**: this one, each ticket thread and the leftovers thread. Reviewers and other subagents stay under their ticket thread, ungrouped.

- **First thing**, before the check, put this thread in the group with `t3_thread_group`. If this thread, or on a resume a ticket thread of the batch, already has a group, use that one. Otherwise make one: a new UUID, the Project's name or a two- or three-word topic for a list of tickets, and a fitting icon in a color no other group uses.
- **Right after each launch**, add the new thread, passing the group's `id`, `name` and `icon` exactly as `t3_thread_list` shows them.
- If the tool is missing or refuses, say so once and carry on without a group.

## 1. Check it is refined

Read every ticket in the batch with its relations, and the spec of its Project if it has one ([tracker.md](../venuta-mode/tracker.md)). The batch is refined when:

- every ticket has `ready-for-agent` and passes the readiness check, and a Project's description is a spec;
- the "blocked by" links have no cycle, and every blocker outside the batch is Done;
- two tickets that change the same flow, or that each add a migration, are linked so one waits for the other.

When something fails, list it with ➡️ the fix and stop. Settling it is `venuta-grill` or `venuta-tickets` work.

Then post the plan: which tickets run in which order, which run side by side, and the **known stops**, where the user must merge: compare what each ticket will change, new dependencies included, with [CODEOWNERS](../../../.github/CODEOWNERS) and the [merge policy](../../../.machinist/merge-policy.md). End with ➡️ "go", and launch nothing before it. That "go" covers every launch below.

## 2. Loop

1. **Launch** every ticket whose blockers are all merged, at most **two ticket threads at a time**: two e2e suites already take the machine to 80% CPU. Read the links from Linear each time. Skip a ticket that already has a thread or an open PR. Use `t3_thread_launch`:
   - `title`: `VEN-<n>: <ticket title>`
   - `clientRequestId`: `deliver-ven-<n>`
   - `workspaceStrategy`: `{ type: worktree, baseRef: origin/main, startFromOrigin: true, branch: <type>/ven-<n>-<slug> }`
   - `modelSelection`: the output of `node .claude/skills/venuta-setup-models/scripts/set-model.mjs --target coordinator`, with `providerInstanceId` passed as `instanceId`
   - `message`: the [ticket brief](#ticket-brief)

   Then add it to the [group](#thread-group).
2. **Report** in a few lines: what merged, what is running (thread links), what waits for the user. Then end your turn. Ticket threads wake you; never poll.
3. **On "merged"**, confirm it on GitHub and that the ticket is Done in Linear, and run `git pull --ff-only` on `main`. Send a thread still running the changes that touch its files. Route the [leftovers](#leftovers). Go back to 1.
4. **On any wake-up**, also check the other running threads. Nudge one that stopped without merging, reporting or asking the user something.
5. **On "stuck"**, read the thread and unblock it when the ticket, the spec or another thread's notes hold the answer. Otherwise bring the user the question, with ➡️. Scope changes are always the user's.

## 3. Finish

When every ticket in the batch is Done:

1. Mark a Project Completed in Linear once it has no open ticket left.
2. Report: what people can now do, a table of ticket, what it added and PR, and what still waits for the user: a link to the leftovers thread when it has open questions, and any bug that is ready in Todo outside the batch.
3. Ask, with ➡️ yes, whether to remove the merged tickets' worktrees. On yes, run `git worktree remove <path>` for each worktree this run created, without `--force`; report any it refuses.
4. Once the user has answered, run the retro in this thread without asking: read `.claude/skills/venuta-retro/SKILL.md` and follow it. It covers the whole batch: this thread, every ticket thread, the leftovers thread and the PRs. A ticket thread's transcripts stay in `~/.claude/projects/` after its worktree is gone; pass that folder to `thread-stats.mjs` with `--dir`.
5. Settle this thread once the retro's chosen changes are applied, or the user chose none.

## Ticket brief

Fill in the ids and append the notes from finished tickets that bear on this one.

> Implement VEN-<n>: read `.claude/skills/venuta-mode/SKILL.md` and follow it. The ticket is settled, and so is its Project spec in Linear (<project id>; leave this out when it has none); read them first. Before anything else run `node scripts/worktree.mjs setup`: it gives this worktree its own database and port. Another ticket may be running beside you, so use at most 5 Playwright workers.
>
> You own this PR until it is merged: fix review findings, CI failures and conflicts with `main` yourself, within the retry cap. When the merge gate wants a human, watch the PR and ask the user in this thread, as `shipping.md` step 7 says.
>
> Ask the user in this thread when you need a decision. When you are stuck, also message the orchestrator thread `<this thread's id>` with `t3_thread_send`.
>
> Once it is merged, check that the ticket is Done and send the orchestrator "VEN-<n> merged, PR #<m>" with two lists: **for the next tickets** (new names and seams, rules the code doesn't show, traps, whether you added a migration) and **leftovers** (review advisories and bugs you didn't fix). Then run `node scripts/worktree.mjs drop` and settle this thread. Launch no other ticket: the orchestrator does that.
>
> Notes from finished tickets: <notes>

## Leftovers

Bugs and advisories that ticket threads leave behind go to one side thread, so they don't widen or hold up the batch. On the first one, launch `Leftovers: <Project, or the ticket ids>` in the project checkout with the same model and add it to the [group](#thread-group); send later ones there. Its brief:

> Evaluate these leftovers; investigate and file only, no fixes. For each: reproduce the claim in a throwaway copy, judge severity, frequency and fix size, and look for duplicates in Linear. File what passes "Worth building" in `.claude/skills/venuta-mode/tracker.md`, and route it by that file's rule for bugs, linking two that change the same flow so one waits for the other. Ask the user in this thread, in one message, every open question with ➡️ your answer; you hold the evidence, so only you ask. Once they answer, mark the tickets ready and send the orchestrator thread `<this thread's id>` one message with the ids you filed and which are ready. Delete the copies and their databases.

A bug that is ready and in the batch's Project joins the batch: tell the user, and launch it like any other ticket without asking. The batch then ends after it.

When that bug sits in code that a ticket still to come builds on or shows to users, run it first: the later ticket waits for it. Say so in the next report.

Questions about leftovers stay in their thread: link it, and leave the asking to it.
