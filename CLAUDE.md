# Venuta

Event platform for corporate events, communities and professional networking.

- **Stack and infrastructure decisions:** `docs/STACK.md` is the source of truth. Read it before adding a dependency, service or environment; propose an ADR in `docs/adr/` to deviate.
- **Domain vocabulary:** `docs/CONTEXT.md`. Use its terms in code, tests and PR titles.
- **TanStack code (Start, Router, Query, Form, Table):** before editing, find the matching entry in `docs/tanstack-skills.md` and run its `intent load` command from `apps/web`. Follow that guidance over memory; TanStack APIs changed recently. Regenerate the map after TanStack upgrades with `pnpm --filter @venuta/web skills:map`.

- **Agent workflow:** start any task with `/venuta-mode`; it routes to the `venuta-*` skills in `.claude/skills/` and the subagents in `.claude/agents/`.

## Where code goes

- `packages/core` — domain logic and interfaces (`Mailer`, later `JobQueue`, `FileStore`, `Embedder`…). Plain TypeScript only.
- `packages/adapters` — implementations of core interfaces (e.g. `LocalMailer` → Mailpit).
- `packages/db` — Drizzle schema, client (`createDb`) and migrations. Standard `pg` driver.
- `apps/web` — TanStack Start app: routes, UI, oRPC router (`src/orpc`). Routes and procedures stay thin and call `core`.

`pnpm depcruise` enforces these boundaries; when it fails, move the code rather than loosen the rule.

## Rules

- **Multi-tenant:** every tenant-owned table has `org_id`, and every query on it is scoped by `org_id`.
- **A person is global:** one user/profile across events; `Registration` links a person to an event.
- **Migrations are expand-then-contract:** add columns/tables first; drop old ones in a later release.
- **Email** goes through `Mailer` only. **Times** are stored in UTC with an IANA time zone.
- **Tests first** for `core`. Tests use real Postgres (docker-compose / CI service container), never Neon.

## Commands

- `pnpm db:up` — start Postgres + Mailpit (Mailpit UI: http://localhost:8025). Then `pnpm db:migrate`.
- `pnpm --filter @venuta/web dev` — app at http://localhost:3000.
- `pnpm verify` — Biome, dependency-cruiser, typecheck, tests. Green before every push.
- `pnpm check:fix` — format + autofix.

## Releases and guardrails

Merges to `main` deploy to staging; production deploys only from a `v*` tag created by a human with `pnpm release` (planned; not built yet). Leave pushes to `main` and force-pushes to the human. Until environments exist, agents may build CI workflows, deploy and check versions; stricter release-stage rules are on the backlog in `docs/STACK.md` (Guardrails). Hold only non-prod credentials (Neon `venuta-nonprod`, Stripe test mode).

`.claude/hooks/guardrails.mjs` (wired in `.claude/settings.json`, tested by `pnpm test:hooks`) enforces this, since GitHub Free has no branch protection. When it blocks a command, stop and hand it to the human; never work around it.
