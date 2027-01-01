# Venuta — Stack and infrastructure

The chosen tool for each concern and the infrastructure plan. Adding a dependency, service or environment outside this list, or replacing one, needs an ADR in `docs/adr/`. Sections marked **planned** are not built yet.

## Tools

| Concern | Choice | Notes |
|---|---|---|
| Language | **TypeScript** (strict) everywhere | |
| Repo | **pnpm** workspaces + **Turborepo** | |
| Developer environment | **mise** | The repo's `mise.toml` loads the gitignored root `.env.local` into every `pnpm` call. Code reads only environment variables |
| Lint + format | **Biome** | |
| Module boundaries | **dependency-cruiser** | Rules and their reasons in `.dependency-cruiser.cjs`; the layering and modules are described in [ADR 0001](adr/0001-layering.md) |
| Dead code | **knip** | Unused files, exports and dependencies fail `pnpm verify`; exemptions and their reasons in `knip.jsonc` |
| Pre-commit | **Husky + lint-staged** | |
| Env validation | **t3env** | Fails the build on missing or wrong env vars |
| Duplicate code | **jscpd** | Not a gate: reviews list the copy-pasted blocks a diff touches (`venuta-review/scripts/duplicates.mjs`) and judge them |
| Web framework | **TanStack Start**, **Query**, **Router**, **Form**, **Table** | Pinned versions. Use `docs/tanstack-skills.md`, not memory. Prefer TanStack CLI add-ons over hand-wiring; not used: `neon` (provisions a throwaway neon.new database and the serverless driver), `clerk`, `prisma`, `convex`, `tRPC`, `eslint` |
| UI | **Tailwind CSS + shadcn/ui** | Owned components, so orgs can be white-labelled. Its calendar brings **react-day-picker** and its command list **cmdk**. Self-host Plus Jakarta Sans (the interface) and Anton (the date on a ticket) through **Fontsource** |
| API | **oRPC** mounted under `/api` | Typed calls plus OpenAPI from the same router; that router is also the future public API. Server functions for web-only UI calls |
| Validation | **Zod** | Shared by oRPC, forms and env |
| ORM | **Drizzle** with the **`pg`** driver (`drizzle-orm/node-postgres`); migrations via `drizzle-kit` | One driver for local Postgres, CI and Neon (through Hyperdrive). `@neondatabase/serverless` speaks HTTP/WebSocket and cannot reach local Postgres |
| Auth | **Better Auth** + organization and email OTP plugins | Enterprise SSO later via its SSO plugin or WorkOS |
| Payments | **Stripe Connect** (direct charges, Accounts v2) via the **`stripe`** SDK + manual Stripe Tax Rates | Each Org is the seller; VAT rate per Ticket Type, no Stripe Tax ([ADR 0006](adr/0006-orgs-sell-their-own-tickets.md)). Receipts and invoices come from Stripe |
| Email | **`Mailer`** interface, templates in **React Email** | Adapters picked by env: `LocalMailer` → Mailpit (dev, preview), in-memory (tests), `ResendMailer` (production) |
| Image storage | **`ImageStore`** interface over the S3 API, signed with **`aws4fetch`** | One adapter, `S3ImageStore`: R2 when deployed, **RustFS** locally; in-memory (tests). Uploads go through the Worker ([ADR 0009](adr/0009-images-upload-through-the-worker.md)) |
| Image cropping | **`react-easy-crop`** | In `ImagePicker`, which every image slot uses; it encodes the crop on a canvas |
| Dates and time zones | **Temporal** via `temporal-polyfill` | [ADR 0003](adr/0003-temporal-for-dates-and-time-zones.md) |
| Calendar | `ics` files, Google/Microsoft calendar links | |
| QR and check-in | `qrcode`; scanning with `BarcodeDetector` + a JS fallback (e.g. `qr-scanner`) | Staff check in from the web app in a phone browser. Tests decode generated codes with `jsqr` |
| OG images | **Satori** through **`workers-og`**, in Inter and Anton, made a PNG by **`@resvg/resvg-wasm`** | Runs only inside Workers, so e2e tests it. `workers-og` can make the PNG itself, but leaks its memory. It can't read WebP, the format banners are stored in: the Cloudflare Images binding converts them first |
| Tickets and badges | Apple/Google Wallet passes; **pdfkit** for a ticket's PDF, in Inter ([ADR 0010](adr/0010-pdf-tickets-with-pdfkit.md)) | Cloudflare Browser Rendering only once a feature needs complex HTML → PDF |
| Search | **Postgres full-text search** | |
| AI matchmaking (later) | **pgvector** + **Claude API** (Haiku class) | Embeddings behind an `Embedder` interface; provider open (VEN-6) |
| i18n | **Paraglide** | Plan strings for translation from the start (EU corporate market) |
| Mobile | Responsive web app only | No native app or PWA; notifications go by email |

### Testing and quality

| Concern | Choice |
|---|---|
| Unit and integration | **Vitest** (`@cloudflare/vitest-pool-workers` for Worker code) |
| Property-based tests | **fast-check** in Vitest for generated Order and Session scenarios |
| Test database | Real Postgres: Docker locally, a service container in CI. Each test runs in a rolled-back transaction, or each Vitest worker gets its own database |
| End to end | **Playwright** |
| Human review | Paths in `.github/CODEOWNERS`, plus what the merge gate flags ([ADR 0008](adr/0008-low-risk-prs-merge-without-a-human.md)) |
| Agent factory | **Machinist**, in Docker outside the repo; merge policy in `.machinist/merge-policy.md`; a weekly audit of merged code files Linear tickets per `.machinist/audit.md` |

### Observability and analytics

| Concern | Choice |
|---|---|
| Errors | **Sentry** (`@sentry/cloudflare`, React) |
| Logs, traces, metrics | **OpenTelemetry → Grafana Cloud**; Workers Logs for quick debugging |
| Uptime and on-call | **Better Stack** |
| Product analytics and feature flags | **PostHog** |

Specs and planning live in **Linear**: a spec is a Project, and its tickets are vertical slices.

## Infrastructure

### Cloudflare

| Need | Product |
|---|---|
| Web app and API | **Workers** |
| Database connections | **Hyperdrive** → Neon, with **Smart Placement** |
| Background jobs | **Queues**, **Cron Triggers**, **Workflows** |
| Realtime (chat, Q&A, polls, presence) | **Durable Objects** with WebSocket hibernation |
| Files and images | **R2** + Cloudflare image transformations |
| Bot protection | **Turnstile** on registration and sign-up; Rate Limiting binding on the API |
| Secrets | `wrangler secret` per environment; GitHub Actions secrets for CI |

Workers limits to design for: 128 MB memory per isolate; Node compatibility is incomplete, so check each library; billing is by CPU time, so waiting on the database is free.

### Database: Neon Postgres (AWS eu-central-1)

Two Neon projects, because Neon API keys cannot be scoped to a branch:

| Project | Branch | Purpose |
|---|---|---|
| `venuta-prod` | `production` | Production, protected, always on |
| `venuta-prod` | `migrate-check-*` | Throwaway copy of prod where the release workflow rehearses migrations |
| `venuta-nonprod` | `staging` | Pre-prod, synthetic seed data only |
| `venuta-nonprod` | `preview/pr-*` | One per PR, branched from `staging`, deleted on merge |
| `venuta-nonprod` | `dev-*` | Optional branches with realistic synthetic data |

- Agents get the `venuta-nonprod` key only; the prod key is used only by the release workflow.
- Extensions: `pgvector`, `pg_trgm`.
- The app connects through Hyperdrive; migrations use the direct (unpooled) connection string.
- Prod PII never goes into non-prod branches (GDPR).
- Nightly `pg_dump` → R2.

### Local development

`docker-compose.yml` runs Postgres (`pgvector/pgvector`, same major version as Neon), Mailpit and RustFS, with a publicly readable `venuta` bucket. Every worktree shares these containers and has its own database and app port, set up by `scripts/worktree.mjs`, so never run `docker compose down` while another one is in use. `wrangler dev` points the Hyperdrive binding at local Postgres, so app code is identical in every environment. For realistic data, use a `venuta-nonprod` `dev-*` branch.

### Environments (planned)

One Cloudflare account; staging and production are separate Workers; all deploys run in GitHub Actions.

| Env | Deployed | Database |
|---|---|---|
| Local | `wrangler dev` (no Cloudflare token needed) | Docker Postgres |
| Preview, one per PR | When the PR gets the `ready` label; deleted on merge or close | `preview/pr-*` |
| Staging | Automatically on merge to `main` | `staging` |
| Production | On a `v*` release tag | `production` |

### CI (GitHub Actions)

- **Every push to a PR** (`.github/workflows/ci.yml`): `pnpm verify`, and Playwright (Chromium) against the built app, both on Postgres and Mailpit service containers and split into about ten jobs, so two PRs fit GitHub's 20 at once; the `verify` and `e2e` jobs only collect the results. `unit` also starts the compose file's RustFS; Playwright uses an in-memory stand-in (`apps/web/e2e/image-store.mjs`), as does any run without `S3_ENDPOINT`. Required to merge, on a branch up to date with `main`, so `main` gets only tested commits.
- **Planned, PR labelled `ready`:** Neon preview branch → migrate → deploy preview Worker → Playwright against it.
- **Planned, push to `main`:** migrate staging → deploy staging → smoke tests → delete the PR's preview branch and Worker.
- **`v*` tag:** rehearse migrations on `migrate-check-*` → migrate prod → deploy prod → wait for `/api/health` to report the tag → smoke tests → GitHub Release.
- Docs-only changes (Markdown, `docs/`, `.claude/`) run only the doc checks; new pushes cancel stale runs on the same branch.

### Releases (planned)

- **Squash-merge** every PR; PR titles use `feat:`, `fix:`, `chore:` prefixes for release notes.
- A human runs `pnpm release <commit>`, which tags **CalVer** `vYYYY.MM.DD.N` (e.g. `v2026.11.14.1`). There is no production branch; the tag is the release. Releases run one at a time.
- Unfinished or risky work merges behind a **PostHog feature flag**, switched off.
- **Rollback** is code only (`wrangler rollback`, or re-release an older tag); migrations never roll back, which is why they are expand-then-contract.
- No releases during live events.
- `/api/health` returns `{ version, commit }`: the tag in production, the commit SHA in staging. Sentry `release` and a PostHog event property carry the same version.
- Public API (later): major version in the path (`/api/v1/...`), additive changes only within a version.
- Internal packages are not versioned (`workspace:*`).

### Guardrails

A ruleset on `main` (the repo is public, so GitHub Free enforces it) requires a PR, a squash merge, passing `verify` and `e2e`, and the code owner's approval for paths in `.github/CODEOWNERS`; it blocks force-pushes and deletion, and only the admin may bypass, through a PR. The [shared policy](../scripts/guardrails/policy.mjs) also stops agents locally from pushing to `main`, force-pushing, destroying local work, using a package manager other than pnpm, and opening a PR whose title and branch name different tickets (Linear closes every ticket either one names when the PR merges); factory branches (`machinist/*`) are exempt, since the factory closes its job's ticket itself. Stricter rules for the release stage are tracked in VEN-5.

Claude and Codex run the same [PreToolUse adapter](../scripts/guardrails/pre-tool-use.mjs) through `.claude/settings.json` and `.codex/hooks.json`. In Codex, trust the project and review the hook with `/hooks` before relying on it. Run `pnpm test:tooling` to check both registrations.

- Agents hold no production credentials: only the Neon `venuta-nonprod` key and Stripe test-mode keys.
- Only a human runs `pnpm release` and `wrangler rollback`. Production migrations run only inside the release workflow.
- Human approval for: prod data changes, branch deletions that lose history, retention changes, DNS and billing.
