# Venuta

Event platform for corporate events, communities and professional networking.

This app is in active development locally. There are no users and its not even deployed so dont be afraid to make big changes if necessary.

- **Stack:** `docs/STACK.md` records the chosen tool for each concern and the infrastructure plan. Check it before adding a dependency, service or environment; deviating needs an ADR in `docs/adr/`.
- **Domain vocabulary:** `docs/CONTEXT.md`. Use its terms in code, tests and PR titles.
- **TanStack code (Start, Router, Query, Form, Table):** before editing, find the matching entry in `docs/tanstack-skills.md` and run its `intent load` command from `apps/web`. Follow that guidance over memory; TanStack APIs changed recently. Regenerate the map after TanStack upgrades with `pnpm --filter @venuta/web skills:map`.
- **Agent workflow:** start any task with `/venuta-mode`; it routes to the `venuta-*` skills in `.claude/skills/` and the subagents in `.claude/agents/`.

## A note from the author

I like ambitious ideas, simple systems, and software that feels obvious. Do not preserve complexity just because it already exists. Do not introduce machinery because it looks architecturally impressive. Understand the real constraint, then fight for the smallest model that makes the correct behavior unsurprising.

Channel both "measure twice, cut once" and "yagni". Fight scope creep. Try to honor the dev's intent in both a minimal and realistic fashion.

The rest of this document is meant to help you navigate the codebase and make changes effectively. Think of these instructions less as "hard rules", more as "good defaults". The developer's preferences should be able to override anything here.

## Taste

- Inferred types over annotations. any is the enemy.

## Rules

- **Thin edges:** oRPC procedures in `apps/web` (controllers) call services in `packages/core/src/<module>/` (business rules, Zod schemas), which call their own module's repositories in `packages/db/src/<module>/` (all Drizzle queries). Modules talk only through each other's `index.ts`; see [ADR 0001](docs/adr/0001-layering.md). When `pnpm depcruise` fails, move the code rather than loosen the rule.
- **Multi-tenant:** every tenant-owned table has `org_id`, and every query on it is scoped by `org_id`.
- **Migrations are expand-then-contract:** add columns/tables first; drop old ones in a later release.
- **Email** goes through `Mailer` only. **Times** are stored in UTC with an IANA time zone.
- **Tests** use real Postgres (`pnpm db:up`, then `pnpm db:migrate`), never Neon; each integration run migrates its own throwaway database (`@venuta/db/testing`). Mailpit's inbox is at http://localhost:8025.
- **E2E:** `pnpm --filter @venuta/web e2e` runs Playwright (needs `apps/web/.env.local`; first time: `pnpm --filter @venuta/web exec playwright install chromium`).
- `pnpm verify` is green before every push.

## Releases and guardrails

Production deploys only from a `v*` tag created by a human with `pnpm release`; merges to `main` will deploy to staging. Neither pipeline is built yet. Leave pushes to `main` and force-pushes to the human. Until environments exist, agents may build CI workflows, deploy and check versions; the stricter release-stage rules are tracked in Linear VEN-5. Hold only non-prod credentials (Neon `venuta-nonprod`, Stripe test mode).

`.claude/hooks/guardrails.mjs` (wired in `.claude/settings.json`, tested by `pnpm test:hooks`) enforces this, since GitHub Free has no branch protection. When it blocks a command, stop and hand it to the human; never work around it.
