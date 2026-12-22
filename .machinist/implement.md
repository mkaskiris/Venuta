# Venuta implement playbook

The factory's implement step reads this from `main`. A factory job follows the same playbooks as
an interactive session, without anyone to ask.

1. **Pick the playbook** from the ticket: a `Bug` label is
   [bug-fix](../.claude/skills/venuta-mode/playbooks/bug-fix.md); a change that keeps behaviour
   as it is is [refactor](../.claude/skills/venuta-mode/playbooks/refactor.md); anything else is
   [feature](../.claude/skills/venuta-mode/playbooks/feature.md). Say which one in
   `assumptions.md`.
2. **Follow its steps up to the commit.** The pipeline's review, publish and merge-gate steps
   replace Gate, Ship and Report. Skip checking out the ticket: the branch is ready.
3. **Nobody can answer.** Where a step asks the user, waits for a reply or needs sign-off, the
   ticket's Decisions answer it first. Otherwise take the step's ➡️ answer (the YAGNI one, the
   library's default) and add it to `assumptions.md`, one line each.
4. **Do the subagents' work yourself.** Where a step hands work to `venuta-scout` or a builder,
   do it in this session.
5. **Load the skills the change reaches**, before editing: `venuta-tdd` always; `venuta-auth` for
   auth, Org, Member or invitation flows; `venuta-payments` for Stripe; `venuta-web-data` for
   loaders, queries, oRPC procedures and what a form does after a save; `venuta-e2e` for any
   spec in `apps/web/e2e`. TanStack code also needs its `intent load` (`AGENTS.md`).
6. **Browser tests:** run only the specs for the flows the change reaches, by file name
   (`pnpm --filter @venuta/web e2e <spec> <spec>`). CI runs the full suite on the PR, and the
   factory brings a failure back to you.
7. **Done** is the ticket's acceptance criteria met and `pnpm verify` green on `HEAD`.
