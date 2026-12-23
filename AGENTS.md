# Venuta

Event platform for corporate events, communities and professional networking.

This app is in active development locally. There are no users and its not even deployed so dont be afraid to make big changes if necessary.

- **Stack:** `docs/STACK.md` records the chosen tool for each concern and the infrastructure plan. Check it before adding a dependency, service or environment; deviating needs an ADR in `docs/adr/`.
- **Domain vocabulary:** `docs/CONTEXT.md`. Use its terms in code, tests and PR titles.
- **TanStack code (Start, Router, Query, Form, Table):** before editing, find the matching entry in `docs/tanstack-skills.md` and run its `intent load` command from `apps/web`. Follow that guidance over memory; TanStack APIs changed recently. Regenerate the map after TanStack upgrades with `pnpm --filter @venuta/web skills:map`.
- **Agent workflow:** start each task with [venuta-mode](.claude/skills/venuta-mode/SKILL.md) (`$venuta-mode` in Codex, `/venuta-mode` in Claude). Tools that read `.agents/skills` share the same files through a link to `.claude/skills`.
- **Factory jobs** (`MACHINIST_DIR` is set; nobody can answer): follow `.machinist/implement.md` instead of `venuta-mode`; the ticket's Decisions are settled. There is no Docker: `.machinist/setup.sh` already installed, migrated and wrote the root `.env.local`, and tests use `TEST_DATABASE_URL`.

Load `diagnosing-bugs` and `codebase-design` when a playbook calls for them. The Matt Pocock plugin prefixes their names with `mattpocock-skills:`. The factory installs them by short name under `~/.agents/skills/`. Where a `venuta-*` skill covers the same work, use it instead of the plugin's: `venuta-tdd` for `tdd`, `venuta-review` for `code-review`, `venuta-domain` for `domain-modeling`, and the shipping playbook for `pr`.

An interactive thread does the work itself. When it does delegate (a review, bulk reading, or orchestration), use [model assignments](.claude/skills/venuta-mode/models.json) and the role briefs in `.claude/agents/`, and follow the [dispatch rules](.claude/skills/venuta-mode/orchestrating.md#dispatch) even when your tool lists a native agent with the same name. Follow the release rules below in every tool.

## A note from the author

I like ambitious ideas, simple systems, and software that feels obvious. Do not preserve complexity just because it already exists. Do not introduce machinery because it looks architecturally impressive. Understand the real constraint, then fight for the smallest model that makes the correct behavior unsurprising.

Channel both "measure twice, cut once" and "yagni". Fight scope creep. Try to honor the dev's intent in both a minimal and realistic fashion.

The rest of this document is meant to help you navigate the codebase and make changes effectively. Think of these instructions less as "hard rules", more as "good defaults". The developer's preferences should be able to override anything here.

## Taste

- Inferred types over annotations, and `any` is the enemy. Derive types from their source (`z.infer` on the Zod schema, Drizzle's inferred row types) instead of writing them twice. One exception: a function that can fail in an expected way declares its `Result` return type ([ADR 0002](docs/adr/0002-expected-failures-are-returned-values.md)).
- Make mistakes fail to compile. When a rule can be a type, a `satisfies` check or a lint rule, make it one instead of writing it down.
- Default to no comment. Write one for what the code can't show: a constraint, a quirk of an outside library or API, an invariant, or why the obvious approach is wrong here. One line where you can, four at most. Don't restate names or signatures, narrate steps, record history or explain the fix you just made; the PR carries that.
- React effects are for syncing with something outside React. Derive values during render and act in event handlers instead of syncing state.
- `apps/web/src/components/ui` components own their look. Pick a `variant` or `size` instead of restyling one with `className`. If none fits and the look is generic, add a variant; a look that belongs to one feature stays in that feature's component. Layout classes (width, flex, margin, position) go on the parent.
- If a rule here fights the task in front of you, say so plainly and get the developer's sign-off before breaking it.

## Rules

- **Thin edges:** oRPC procedures in `apps/web` (controllers) call services in `packages/core/src/<module>/` (business rules, Zod schemas), which call their own module's repositories in `packages/db/src/<module>/` (all Drizzle queries). Modules talk only through each other's `index.ts`, and only downward in the ranked `modules` list in `.dependency-cruiser.cjs`; a higher module orchestrates what a lower one can't reach. See [ADR 0001](docs/adr/0001-layering.md). When `pnpm depcruise` fails, move the code rather than loosen the rule.
- **Multi-tenant:** every tenant-owned table has `org_id`, and every query on it is scoped by `org_id`, by the signed-in Person, or to public (Published) data in its own `WHERE`; see [ADR 0001](docs/adr/0001-layering.md).
- **Concurrent writes:** a write under an Event locks the Event, reads, decides in code and returns its refusal reason, with no outside API call while the lock is held; a form's edit also sends the `version` it loaded; see [ADR 0005](docs/adr/0005-concurrent-writes.md).
- **Migrations, until the first release:** drop, rename and reshape freely; nothing holds data worth keeping. Never edit a merged migration (Drizzle won't re-run it, so databases drift); add a new one. `pnpm db:reset` rebuilds this checkout's local database. Expand-then-contract starts with the first deploy.
- **Email** goes through `Mailer` only. **Times** are stored in UTC with an IANA time zone.
- **Tests** use real Postgres (`pnpm db:up`, then `pnpm db:migrate`), never Neon; each integration run migrates its own throwaway database (`@venuta/db/testing`). Mailpit's inbox is at http://localhost:8025.
- **E2E:** `pnpm --filter @venuta/web e2e` runs Playwright (needs the root `.env.local`, which `node scripts/worktree.mjs setup` writes in a worktree; first time: `pnpm --filter @venuta/web exec playwright install chromium`).
- `pnpm verify` is green before every push; `.husky/pre-push` runs it.
- **Commit and PR titles** are Conventional Commits (`feat:`, `fix:`, `test:`, `refactor:`, `chore:`, optional scope), no trailing period. The PR title becomes the squash commit on `main`, so it follows the same rule.

## Hit every surface

The easiest defect to ship is a change that works on the path you tested and is missing everywhere else. Before calling work done, walk this list and say which entries applied:

- **Roles.** Owner, admin and staff Members see and may do different things, and so do signed-in Persons who are not Members and signed-out visitors. Check each one the change reaches.
- **Tenancy.** A second Org must not see or touch the first one's data. New queries are scoped by `org_id`.
- **Reverse states.** If you added a way in, add the way out and a way to see it. Invite needs revoke. A way in may be final when undoing it would move money or email people again; the ticket says so, and the confirm says it can't be undone. Any other one-way door is a bug.
- **Side effects.** A change that should notify someone sends its email through `Mailer`; check it lands in Mailpit.
- **Text.** New user-facing strings go through Paraglide so they can be translated.
- **Docs.** Check whether the change makes `docs/CONTEXT.md`, `docs/STACK.md` or an ADR inaccurate.

## Ways to hurt yourself

1. **Killing by name.** Never `taskkill /IM node.exe`, `Stop-Process -Name node`, `pkill node` or kill a PID found by matching a name or path. T3 Code, the app driving you, runs on Node on this machine. Stop only a process whose PID you captured when you started it, or use your harness's own stop for background tasks.
2. **Touching the agent's own state.** `~/.t3` holds the developer's live T3 Code data. Never write to it or clean it up.
3. **Leaving servers behind.** Run dev servers from your own shell so they end with your session, and stop what you started before you finish.

## Docs and work artifacts

- Most code changes need no doc change; agents can read the code. A doc records decisions and their reasons, constraints that span modules, and traps the source doesn't reveal. Before adding a paragraph, ask what someone would get wrong without it.
- When a documented decision changes, rewrite or remove the affected text. Don't append a second account of the new behavior.
- A reason local to one spot goes in a short code comment, not a doc.
- Don't commit implementation plans, research notes or scratch files. Keep them outside the repo, or in the gitignored `.claude/tmp`. The Linear issue and the merged PR are the record.

## Releases and guardrails

Production deploys only from a `v*` tag created by a human with `pnpm release`; merges to `main` will deploy to staging. Neither pipeline is built yet. Leave pushes to `main` and force-pushes to the human. An agent may squash-merge its PR once the review, the [merge gate](.claude/skills/venuta-mode/gates.md#merge-gate) and CI have all passed; every other PR waits for the human. Until environments exist, agents may build CI workflows, deploy and check versions; the stricter release-stage rules are tracked in Linear VEN-5. Hold only non-prod credentials (Neon `venuta-nonprod`, Stripe test mode).

Claude and Codex share [local guardrails](scripts/guardrails/policy.mjs) for Git writes and PR ticket IDs. When a guardrail blocks a command, stop and hand it to the human. Never work around it. The release rules apply even when hooks are unavailable.
