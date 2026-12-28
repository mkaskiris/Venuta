# Venuta

Event platform for corporate events, communities and professional networking.

Venuta is in active development. It isn't deployed yet and has no users, so anything can change without notice.

## What works today

- **Events:** organizations draft, preview, publish and cancel events, in person or online, with an agenda, a line-up and images.
- **Tickets:** free and paid ticket types with capacities and VAT rates. Buyers can order up to 10 tickets at once and name each attendee.
- **Payments:** each organization sells its own tickets through its own Stripe account.
- **Check-in:** staff scan ticket QR codes from a phone browser, or check people in by hand from the attendee list.
- **Teams:** organizations invite members as admins or staff.

Communities, networking between attendees and sponsors are planned. The [domain glossary](docs/CONTEXT.md) defines each of these terms and the rules behind them.

## Stack

TypeScript, TanStack Start, oRPC, Drizzle, Postgres, Better Auth, Stripe Connect and Tailwind CSS, built to run on Cloudflare Workers. [docs/STACK.md](docs/STACK.md) lists every tool and the infrastructure plan.

## Run it locally

You need Node 22 or later, pnpm, Docker and [mise](https://mise.jdx.dev).

```bash
cp .env.example .env.local   # then set BETTER_AUTH_SECRET: openssl rand -base64 32
mise trust                   # lets mise load .env.local
pnpm install
pnpm db:up
pnpm dev                     # migrates the database, then starts the app
```

The app runs at http://localhost:3000, and the emails it sends land in Mailpit at http://localhost:8025. Paid tickets need a Stripe test-mode key; [.env.example](.env.example) explains each variable.

`pnpm verify` runs every check and test except the end-to-end ones, which run with `pnpm --filter @venuta/web e2e`.

## Repository layout

| Path | Contents |
|---|---|
| `apps/web` | The web app and its API |
| `packages/core` | Business rules and validation schemas |
| `packages/db` | Database schema, migrations and queries |
| `packages/adapters` | Email, payments and image storage |
| `docs/adr` | Architecture decisions and their reasons |

[ADR 0001](docs/adr/0001-layering.md) explains how the layers fit together, and [AGENTS.md](AGENTS.md) has the working rules for people and coding agents.

## License

The source is public to read, but it is not open source. All rights are reserved; see [LICENSE.md](LICENSE.md).
