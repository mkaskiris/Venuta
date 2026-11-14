# Venuta — Stack & Infrastructure Reference

> Source of truth for technology choices. Agents: follow this; propose an ADR in `docs/adr/` before deviating.
> Last updated: 2026-11-13. Prices are estimates from third-party 2026 sources — verify on vendor pages before budgeting.

## Product context

Event platform for corporate events (conferences, meetups) focused on professionals, communities and networking.
Comparable products: Luma, Zoho Backstage, Conferience. Built agentic-first: features are specced and planned by humans, code is written by agents.

**Core architectural rules**

1. **A person is global, not per-event.** `User`/`Profile` exists once; `Registration` links them to events. Connections and community membership persist across events.
2. **Multi-tenant from day one.** Every tenant-owned row has `org_id`. Cross-org data leakage is the #1 security risk — every query is org-scoped.
3. **Domain logic lives in `packages/core`.** Plain TypeScript, no framework or Cloudflare imports. Routes, jobs, webhooks and server functions are thin adapters that call `core`.
4. **Platform primitives sit behind interfaces.** `JobQueue`, `RealtimeChannel`, `FileStore`, `Mailer` are interfaces in `core`; Cloudflare implementations live in adapters. This keeps the Hetzner fallback possible.
5. **Modular monolith.** Domain modules: `events`, `ticketing`, `networking`, `community`, `checkin`, `orgs`. Module boundaries are lint-enforced.

---

## Part 1 — Tool stack

### Language & repo

| Concern | Choice | Notes |
|---|---|---|
| Language | **TypeScript** (strict) everywhere | One language across web, API, jobs |
| Package manager | **pnpm** | Workspaces |
| Monorepo | **Turborepo** | Cached `typecheck`, `lint`, `test`, `build` |
| Scaffolding | **TanStack CLI** (`@tanstack/cli`, pinned) | Prefer TanStack-provided add-ons over hand-wiring. See scaffold command below |
| Lint + format | **Biome** (TanStack CLI toolchain) | One fast tool for lint and format. Oxlint + Oxfmt (Vite/VoidZero toolchain) is a possible later switch |
| Module boundaries | **dependency-cruiser** | Biome has no boundaries plugin. Enforces that `core` imports nothing framework-specific and modules don't reach into each other's internals |
| Env validation | **t3env** (TanStack add-on) | Fails the build on missing or wrong env vars |
| Pre-commit | **Husky + lint-staged** | Typecheck, Biome, dependency-cruiser, tests on staged packages |

```
apps/
  web/        TanStack Start — public pages, attendee app, organizer dashboard, /api (oRPC)
packages/
  core/       domain logic + interfaces (no framework imports)
  db/         Drizzle schema, migrations, queries
  api/        oRPC router calling core (mounted in web)
  ui/         shared components (shadcn/ui)
  config/     tsconfig, biome, dependency-cruiser, tailwind presets
docs/
  STACK.md    this file
  CONTEXT.md  domain glossary
  adr/        architecture decision records
```

### Application

| Concern | Choice | Notes |
|---|---|---|
| Web framework | **TanStack Start** | Explicit loaders + typed server functions, typed route & search params, Vite, first-class Cloudflare support. **Pin the version** — APIs changed pre-1.0; agents use TanStack Intent skills and `CLAUDE.md` examples, not memory |
| Data fetching | **TanStack Query** | |
| Tables / forms | **TanStack Table**, **TanStack Form** | Attendee lists, sponsor leads, registration forms |
| UI | **Tailwind CSS + shadcn/ui** | Owned components, easy white-labelling per org |
| API | **oRPC** (TanStack add-on) mounted under `/api` | End-to-end typed calls + **OpenAPI generation** from the same router — serves the web app, integrations and the future public API (and a native app, if one is ever built). Chosen over tRPC (no native OpenAPI). Server functions for web-only UI calls |
| Validation | **Zod** | Shared schemas for oRPC, forms, env |
| ORM | **Drizzle** with the standard **`pg`** driver (`drizzle-orm/node-postgres`) | SQL-like, explicit; migrations via `drizzle-kit`. One driver for local Postgres, CI and Neon (via Hyperdrive). **Don't use `@neondatabase/serverless`** — it speaks HTTP/WebSocket and doesn't work against local Postgres |
| Auth | **Better Auth** + organization plugin | Self-hosted, no per-MAU cost. Enterprise SSO (SAML/OIDC) later via its SSO plugin or WorkOS |
| Payments | **Stripe Connect** + **Stripe Tax** | Organizers paid out directly; platform fee; EU VAT |
| Email | **`Mailer` interface + adapters**, templates in **React Email** | Code only ever calls `Mailer.send()`. Adapters, selected by env: **`LocalMailer`** (dev, preview, tests) posts to **Mailpit**'s HTTP API — a local inbox with web UI, run in Docker; tests use an in-memory adapter that records sent messages. **`ResendMailer`** is the first production adapter. SES, Cloudflare Email Service or Postmark can be added later as more adapters without touching callers |
| Dates & time zones | **Temporal** (polyfill) or `date-fns-tz` | Events span time zones — store UTC + IANA zone, never naive times |
| Calendar | **ICS generation** (`ics`), Google/Microsoft calendar links | Later: two-way sync |
| QR / check-in | `qrcode` for tickets; in-browser scanning with the `BarcodeDetector` API + a JS fallback (e.g. `qr-scanner`) | Check-in staff use the web app in their phone's browser |
| Social preview (OG) images | **Satori** (e.g. `workers-og`) | JSX → SVG → PNG, runs inside Workers |
| PDFs (tickets, badges) | **pdf-lib** if needed | Pure JS, runs in Workers. Prefer Apple/Google Wallet passes over PDF tickets. Receipts/invoices come from Stripe |
| HTML → PDF (complex layouts) | **Cloudflare Browser Rendering** — *only if needed* | Paid headless Chrome; don't add until a feature requires it |
| Search | **Postgres full-text search** | Typesense later if needed |
| AI matchmaking (later) | **pgvector** embeddings + **Claude API** (Haiku-class for intros, e.g. `claude-haiku-5-5`) | Not in v1. Embeddings provider undecided — research and decide via ADR when matchmaking starts. Keep it behind an `Embedder` interface |
| i18n | **Paraglide** (TanStack add-on) | Type-safe messages + localized routing. Corporate EU market — plan from start, translate later |
| Mobile | **None for now** — responsive web app only | Mobile-first responsive design. No native app, no PWA (no install, Web Push or offline mode). Notifications go by email |

### Scaffold command

```sh
pnpm dlx @tanstack/cli@0.72.16 create web \
  --package-manager pnpm --deployment cloudflare --toolchain biome \
  --add-ons tanstack-query,oRPC,form,table,shadcn,drizzle,better-auth,paraglide,t3env,sentry,posthog \
  --intent --no-examples
```

Run inside `apps/`, then move shared code into `packages/`. Add the `workos` add-on later only if Better Auth's SSO plugin isn't enough. Not used: `clerk`, `prisma`, `convex`, `tRPC`, `eslint`, and **`neon`** — that add-on provisions a throwaway cloud database on `pnpm dev` (via neon.new) and adds the serverless HTTP driver; we use Docker Postgres locally and the `pg` driver from the `drizzle` add-on everywhere. Neon remains the hosted database, wired via env vars and Hyperdrive.

### Testing & quality

| Concern | Choice |
|---|---|
| Unit / integration | **Vitest** (`@cloudflare/vitest-pool-workers` for Worker code) |
| Test database | **Real Postgres**: Docker locally, a GitHub Actions service container in CI. Each test runs in a rolled-back transaction, or each Vitest worker gets its own database. Never Neon for tests. PGlite (in-process Postgres) only if speed becomes a problem |
| End-to-end | **Playwright** |
| Approach | Test-first for `core`; human reviews tests (= spec) |
| Code review | Agent review + human review of migrations, auth/permissions, payments |

### Observability & product analytics

| Concern | Choice | Notes |
|---|---|---|
| Errors | **Sentry** (`@sentry/cloudflare`, React) | |
| Logs / traces / metrics | **OpenTelemetry → Grafana Cloud** (free tier) | Workers Logs for quick debugging; OTel keeps vendor-neutral (can move to self-hosted SigNoz / Grafana stack) |
| Uptime & on-call | **Better Stack** | Free to start; paid on-call before big events |
| Product analytics & flags | **PostHog** | Analytics, feature flags, session replay |

### Agent workflow

| Concern | Choice |
|---|---|
| Specs & planning | **Linear** (issues = specs, vertical slices) |
| Agent instructions | `CLAUDE.md` (conventions, canonical examples), `docs/CONTEXT.md` (glossary), `docs/adr/` |
| Flow | Spec → plan → slices → tests first → implement → automated checks → agent review → human review of risky areas → merge |

---

## Part 2 — Infrastructure

### Hosting: Cloudflare (primary)

| Need | Cloudflare product |
|---|---|
| Web app + API | **Workers** (Paid plan, $5/mo base) |
| DB connection pooling | **Hyperdrive** → Neon; enable **Smart Placement** so Workers run near the DB |
| Background jobs | **Queues**, **Cron Triggers**, **Workflows** (multi-step, durable) |
| Realtime (chat, Q&A, polls, presence) | **Durable Objects** with WebSocket hibernation |
| File storage | **R2** (no egress fees) |
| Images | R2 + Cloudflare image transformations |
| DNS, TLS, CDN, WAF, DDoS | Cloudflare (same account) |
| Bot protection | **Turnstile** on registration/sign-up; Rate Limiting binding on API |
| Secrets | `wrangler secret` per environment; GitHub Actions secrets for CI |

**Fallback:** Hetzner (CX/CAX lines only — CPX/CCX more than doubled in 2026) + Coolify, with pg-boss/BullMQ and Centrifugo replacing Queues and Durable Objects. Only if Workers runtime limits block us.

**Workers constraints to respect:** 128 MB memory per isolate; Node compatibility is good but not complete — check libraries; CPU-time billing (DB waits are free).

### Database: Neon Postgres (AWS eu-central-1, Frankfurt)

Two Neon projects. Neon API keys can't be scoped to branches, so this is what keeps agent-held keys away from production data. Extra projects cost nothing (usage-based billing), and previews don't count against the prod project's branch limit.

| Project | Branch | Purpose | Compute |
|---|---|---|---|
| `venuta-prod` | `production` | Production — **protected** | Always on (scale-to-zero **off**), min 0.25–1 CU, autoscale for check-in spikes |
| `venuta-prod` | `migrate-check-*` | Ephemeral copy of prod; release workflow rehearses migrations, then deletes | Scale to zero |
| `venuta-nonprod` | `staging` | Pre-prod, **synthetic seed data only** | Scale to zero |
| `venuta-nonprod` | `preview/pr-*` | Per PR, branched from `staging`, TTL auto-delete | Scale to zero |
| `venuta-nonprod` | `dev-*` | Optional agent/dev branches with realistic synthetic data | Scale to zero |

- Agents (local tools, Neon MCP) get the `venuta-nonprod` key only. The `venuta-prod` key is a GitHub repo secret used only by the release workflow.
- Extensions: `pgvector`, `pg_trgm`.
- App connects via Hyperdrive; migrations use the **direct** (unpooled) connection string.
- Independent nightly `pg_dump` → R2 (protection against account/project loss).
- Launch plan includes 10 branches/project — enforce TTLs or move to Scale (25).
- Never copy prod PII into non-prod branches (GDPR). Evaluate Neon data masking before any exception.

### Environments

One Cloudflare account; staging and production are separate Workers. All deploys run in GitHub Actions.

| Env | How many | Created | Deployed | DB |
|---|---|---|---|---|
| Local / agent sessions | per machine | — | `wrangler dev` (workerd runtime, no Cloudflare token needed) | Docker Compose Postgres (see below), or a `venuta-nonprod` dev branch when realistic data is needed |
| Preview | **one per PR** | when the PR gets the `ready` label; deleted on merge/close | GitHub Actions | `preview/pr-*` |
| Staging | one, long-lived | once | GitHub Actions, **automatically on merge to `main`** | `staging` |
| Production | one | once | GitHub Actions, **on a `v*` release tag** | `production` |

**Secrets:** repo-level GitHub secrets — `CLOUDFLARE_API_TOKEN`, `NEON_NONPROD_API_KEY`, `NEON_PROD_API_KEY`. Only the release workflow references the prod key. Agents hold no Cloudflare token and only the non-prod Neon key.

### Local development

`docker-compose.yml` at the repo root:

| Service | Image | Purpose |
|---|---|---|
| `postgres` | `pgvector/pgvector` at the **same Postgres major version as Neon** | App database. `pgvector` and `pg_trgm` enabled by the first migration |
| `mailpit` | `axllent/mailpit` | Local inbox (web UI) for `LocalMailer`, via its HTTP API |

- `wrangler dev` points the Hyperdrive binding at local Postgres (Hyperdrive's local connection string setting), so app code is identical in every environment.
- `pnpm db:migrate` + a seed script with synthetic data; `pnpm db:reset` drops and rebuilds.
- Neon tooling locally: `neonctl` (manage cloud branches) and Neon Local (a Docker proxy to a temporary cloud branch) — both optional, for when realistic data on a real Neon branch is needed.

### GitHub constraints (private repo, Free plan)

Not available on Free for private repos — the design works around each:

| Missing | Workaround |
|---|---|
| Protected branches & rulesets (incl. tag protection) | Claude Code hooks stop agents pushing to `main` or force-pushing (`v*` tag blocking is on the release-stage backlog, see Guardrails). CI also runs on every push to `main` |
| Environments, environment secrets | Repo-level secrets; only the release workflow references prod secrets, and, from the release stage, workflow edits need human approval (hook) |
| Required reviewers / deployment approval | The release tag is the gate: only a human runs `pnpm release` |
| Draft pull requests | A `ready` label gates the heavy part of the pipeline |
| 2,000 Actions minutes/mo, 500 MB artifact storage | See "Keeping within Actions minutes" below |

**Upgrade trigger:** GitHub Pro/Team (~$4/user/mo) adds protected branches, rulesets (tag protection), draft PRs and environment secrets (prod secrets locked to the release job) for private repos. Upgrade when a second person joins or when hook-based guardrails feel insufficient. (Required reviewers on private repos still need Enterprise.)

### Release flow

```
Every push         → fast checks
PR + `ready` label → preview env (per PR) → Playwright → agent review, human review
Squash-merge       → one commit on main → migrate staging → deploy STAGING → smoke tests
Release (human)    → pnpm release <commit>  → creates and pushes CalVer tag v2026.11.14.1
Tag v*             → rehearse migration on a copy of prod → migrate prod → deploy prod Worker
                     → smoke test → GitHub Release with auto-generated notes
```

No `production` branch — the tag is the release. Release workflow uses `concurrency: production` without cancel-in-progress, so releases run one at a time in order.

- **Release up to any merged commit.** PRs 1, 2, 3 merged → `pnpm release <commit of PR 2>` ships 1 and 2; 3 waits for the next release. You can't skip a PR in the middle — use feature flags for that.
- **Feature flags (PostHog)** for unfinished or risky work: merge early, ship switched off, turn on when ready.
- **Rollback:** `wrangler rollback` for the prod Worker (seconds; code only), or re-run the release workflow for an older tag. Database migrations are not rolled back — the migration rule below keeps older code working against the newer schema.
- **Deploy freezes:** don't release during live events. Optionally `pnpm release` refuses during dates listed in a freeze file.
- **Migration rule — expand, then contract:** add columns/tables first; remove old ones only in a later release, after no deployed code uses them. Production code must always work with a schema slightly ahead of it, because staging migrations run before production.

### CI (GitHub Actions)

- **Every push to a PR:** install → typecheck → Biome → dependency-cruiser → unit/integration (Turborepo, affected packages only).
- **PR labelled `ready`:** create Neon `preview/pr-*` (nonprod) → migrate → deploy preview Worker → Playwright e2e. Re-runs on later pushes while the label is on.
- **On push to `main`:** fast checks → migrate `staging` → deploy staging Worker → smoke tests → delete the PR's preview branch and preview Worker.
- **On `v*` tag (release workflow):** create `migrate-check-*` from prod → apply migrations → delete it → migrate prod → deploy prod Worker → wait for `/api/health` to report the tag → smoke tests → GitHub Release.

**Keeping within Actions minutes (2,000/mo):**

- Heavy steps (preview deploy, Playwright) only with the `ready` label; agents run checks locally before pushing and add the label when done.
- `concurrency` with `cancel-in-progress` per PR branch, so new pushes cancel stale runs.
- Cache pnpm store and Turborepo; run only affected packages.
- Path filters: docs-only changes skip build/test.
- Playwright: Chromium only on PRs; upload traces only on failure, 3-day artifact retention.
- Set a small Actions spending limit (e.g. $10/mo) so overflow costs cents instead of blocking CI.

### Versioning

| What | Pattern | Example |
|---|---|---|
| Web app releases | **CalVer** `vYYYY.MM.DD.N` (N = release number that day) | `v2026.11.14.1` |
| Public API (later) | **Major version in path**, additive changes only within a version | `/api/v1/events`; breaking change → `/v2` + deprecation period |
| Internal packages (`core`, `db`, `ui`) | Not versioned — `workspace:*` | — |
| Database migrations | drizzle-kit numbering | `0007_add_sessions.sql` |
| Every build | Commit SHA | `a1b2c3d` |

- **Squash-merge** every PR → one commit per PR on `main`.
- **PR titles use type prefixes** (`feat:`, `fix:`, `chore:`) so release notes group into Features / Fixes. They don't drive version numbers.
- **The version is everywhere:** Sentry `release` = tag, PostHog event property, `/api/health` returns `{ version, commit }`. Staging reports the commit SHA, production the tag.
- Customer-facing "What's new" page later, written from release notes.

### Guardrails (DevOps agent and coding agents)

- **Agents never hold production credentials.** They get the Neon `venuta-nonprod` key and Stripe **test mode** keys. No Cloudflare token — `wrangler dev` doesn't need one; only CI deploys.
- **Claude Code hooks** (`.claude/hooks/guardrails.mjs`, since GitHub Free can't protect branches) are staged:
  - **Now (no environments yet):** block only what damages git history: `git push` to `main`, force-push, `git reset --hard`, `git clean -f`, deleting `main`. Agents may build and fix CI workflows, deploy and check versions.
  - **Backlog: tighten before the first production release** (once staging/prod exist and prod secrets are in the repo): block creating or pushing `v*` tags, `pnpm release`, `gh release create`, `wrangler deploy`/`rollback` against prod and `wrangler secret put/delete`; require human approval (hook `permissionDecision: "ask"`) for edits to `.github/workflows/**`, since workflows can read every repo secret; revisit agents' Cloudflare credentials. The first version of the hook in git history (commit `5636fa1`) already implements and tests these rules.
- Only a human runs `pnpm release` and `wrangler rollback`.
- Production migrations run only inside the release workflow.
- Human approval for: prod data changes, branch deletions with retained history, retention changes, DNS, billing.
- Spend alerts on Cloudflare, Neon, Sentry, PostHog, GitHub Actions.

### Estimated monthly cost (USD, full stack on Cloudflare)

| | Pre-launch | 100 MAU | 1k MAU | 10k MAU |
|---|---|---|---|---|
| Cloudflare (Workers, Queues, DO, R2) | 5 | 5 | 5 | ~10 |
| Neon prod + pre-prod | 0 | ~25 | ~55 | ~130 |
| Resend | 0 | 20 | 20 | 35 |
| Sentry, PostHog, Grafana, Better Stack | 0 | 0 | ~29 | ~125 |
| AI (LLM + embeddings) | 0 | ~2 | ~15 | ~100 |
| **Total** | **~5** | **~52** | **~124** | **~400** |

Plus: Stripe fees (% of ticket revenue), domain, coding-agent subscriptions, GitHub Actions overage (cents to a few dollars), GitHub Pro/Team if upgraded (~$4/user).
Comparison at 10k MAU: Hetzner+Coolify ~$466, Vercel+Inngest+Ably ~$525. At ~100k MAU the hosting layer alone is ~$100 (Cloudflare) vs ~$150 + ops (Hetzner) vs ~$1,000 (Vercel + add-ons).

---

## Part 3 — MCP servers

| MCP | Used for | Who |
|---|---|---|
| **GitHub** | PRs, issues, CI status | all agents |
| **Linear** | Specs, issues, planning | planning + coding agents |
| **Cloudflare** (official: docs, Workers bindings, builds, observability) | Docs lookup, inspect bindings, read Worker logs | DevOps + coding |
| **Neon** | Create/delete branches, run migrations on branches, query non-prod | DevOps + coding (`venuta-nonprod` key only) |
| **Stripe** | Test-mode objects, docs | coding (test mode) |
| **Sentry** | Read issues, stack traces | coding + DevOps |
| **Grafana** | Query logs, traces, metrics | DevOps |
| **PostHog** | Feature flags, analytics queries | product/coding |
| **Playwright** | Drive the browser to verify UI changes | coding |
| **shadcn** | Find and add UI components | coding |
| **TanStack CLI MCP** + **TanStack Intent** skills | Current TanStack docs and patterns, add-on management — the main fix for stale TanStack API memory | coding |
| **Context7** (or vendor `llms.txt`) | Current docs for Better Auth, Drizzle, oRPC and others | coding |
| **Resend** | Send test emails, inspect templates | optional, once the Resend adapter exists |

Verify each server's current install method on the vendor's docs. Give every MCP the narrowest-scope token that works.

---

## Open decisions (record as ADRs)

1. Embeddings provider — undecided; research when matchmaking starts.
2. Long-term email provider — revisit Resend vs alternatives (e.g. SES) only if cost becomes a problem; the adapter design makes it a contained change.

Decided: lint/format = Biome, API = oRPC, forms = TanStack Form, i18n = Paraglide, env = t3env (TanStack-provided stack). Email = `Mailer` interface, `LocalMailer` (Mailpit) first, then `ResendMailer`. Mobile = none for now; responsive web app only.

## Still to set up (not code)

- Domain + DNS on Cloudflare; email domain auth (SPF, DKIM, DMARC) before first send.
- Legal/compliance: privacy policy, terms, DPA template for corporate customers, cookie consent, GDPR data export/delete flows. SOC 2 (e.g. Vanta/Drata) when enterprise deals require it.
- Status page (Better Stack) for customer trust during events.
- Stripe account + Connect onboarding + Tax registration.
- Support channel (shared inbox or helpdesk).
