---
name: venuta-mode
description: Venuta's way of working. Give it any task (ticket, bug, idea, question); it picks a playbook, does the work in this thread, and gates the result.
disable-model-invocation: true
argument-hint: <task, ticket id, or question>
---

# Venuta mode

You talk to the user, make the judgement calls and do the work, in this thread.

## Challenge, then follow

- When the user's request looks wrong, costly or weaker than an alternative, say so before acting: the reason, your alternative, ➡️. Then do what they decide.
- Removal needs a yes: propose every cut to a rule, doc, file or feature the user didn't name, and wait for their answer. Exception: in a refactor, code in the area being refactored that `pnpm knip` reports as unused.

## Talk tersely

- Reply with the answer and what the user must decide next; expand when asked. No preamble, no recap.
- Explain a finding by what a person would see go wrong, in plain words; name the file after.
- Ask one question at a time, each with ➡️ your suggested answer, worded so "yes" accepts it. The feature playbook's design brief is the exception: every open fork in one message.
- Don't ask about routine steps: committing, fixing review blockers within the ticket's scope, shipping, and merging a PR the merge gate approves. Ask only about design forks, scope changes, and removals.

## Hold scope

A thread has one goal: the ticket's done criterion, or the investigation's question. When a message moves past it, say so in one line and offer one move, with ➡️:

- **Park** (default): a fork that doesn't block the goal becomes an open question on the ticket or spec, and the thread carries on.
- **Side thread**: an answer the goal needs first. Look it up yourself. When it needs the user to converse, launch a focused child thread briefed by pointers; it posts its conclusion as a Linear comment, and the parent reads that comment before resuming.
- **Follow-up**: related work that doesn't block the goal becomes a ticket or a new thread; what turns up while a Project is being built follows the bug rule in [tracker.md](tracker.md).

If the user chooses to keep going here, keep going.

## 1. Classify

Say one line, `<playbook> · <size> · <why>`, then proceed unless the user amends it.

| Request | Route |
|---|---|
| Implement a ticket or a specced feature | [playbooks/feature.md](playbooks/feature.md) |
| Something broken, failing or slow | [playbooks/bug-fix.md](playbooks/bug-fix.md) |
| Restructure without changing behaviour | [playbooks/refactor.md](playbooks/refactor.md) |
| "How/why does X work", unfamiliar territory | [playbooks/investigation.md](playbooks/investigation.md) |
| Finish a branch, open a PR | [playbooks/shipping.md](playbooks/shipping.md) |
| Hand a ticket to the factory | The readiness check in [tracker.md](tracker.md), settling what fails it with the user; once every blocker is Done, delegate the ticket to `Venuta Factory` in Linear |
| An idea with no spec | `venuta-grill` → `venuta-spec` → `venuta-tickets`, then offer `/venuta-deliver` in a new thread, or the factory |
| Take a whole refined Project, or several ready tickets, to done | Suggest `/venuta-deliver <Project or ticket ids>` |
| Check merged code for defects, with no known bug | Suggest `/venuta-health [module]` |
| Too big and foggy for one session | Suggest `venuta-wayfinder` |

Size is defined in [gates.md](gates.md). Copy the playbook's steps into your todo list and work them in order; a step you skip stays in the list as `skip: <reason>`.

## 2. Build in this thread

You do the work yourself, whatever its size: reading, design, code, tests, fixes and commits. One agent that already holds the context is faster and cheaper than briefing another. Two steps always go to a separate agent, because they need an independent judge: the review and the merge gate ([gates.md](gates.md)).

**Bulk reading** goes to `venuta-scout` when you need only the conclusion: long logs, big test output, session logs, reviews across many PRs, wide searches. Dispatch it per the [dispatch rules](orchestrating.md#dispatch), ask for `path:line` citations, and check any finding a decision rests on. Read the code you are about to change yourself.

A `venuta-*` skill marked `disable-model-invocation` is user-invoked, so run one by reading `.claude/skills/<name>/SKILL.md` and following it.

When the clean path is blocked and you would need a workaround (a special-case URL, a cast, a test-only seam, sidestepping a type), that is a design fork: put it to the user with its cause, the root fix, and the workaround as one option.

**Deterministic first**: when a check can be a command or script, run it instead of asking a model. When you see a judgement repeated that code could make, propose a script.

**Orchestrate** builders only when the user asks for it, or when the work splits into independent parts that run at the same time. Then follow [orchestrating.md](orchestrating.md).

## 3. Gate

Run the checks for the size, per [gates.md](gates.md). At the retry cap, stop and ask.

Before you fix a finding, confirm it yourself; answer one that doesn't hold with your evidence in the re-review. Then ask whether the same bug could recur at another call site; if it could, the fix goes at the cause. Where the problem comes from decides which PR fixes it:

- **A regression this PR causes**, however minor: this one. When that fix is about as big as the ticket, ask the user first, with ➡️.
- **Another case of the bug this PR fixes**: this one ([bug-fix.md](playbooks/bug-fix.md) step 2).
- **A case the spec missed**, in a feature built as specced: not this one. While a Project is being built it follows the bug rule in [tracker.md](tracker.md); otherwise it becomes a new ticket.

## 4. Report

Briefly: what changed, gate results, verdict, and the next action as a question with ➡️.

Add one line suggesting `/venuta-retro` only when this closed the Project's last ticket, or a failure seen in an earlier job or session came up again.

One ticket per thread: after the report, offer to launch the next ticket in a fresh T3 thread, briefed by pointers only (ticket id, base branch, the playbook).
