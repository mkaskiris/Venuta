# 1. Layering and modules

Status: accepted 2026-11-15 (VEN-12) · amended 2026-11-27 (VEN-56) · amended 2026-12-10 (VEN-78) · amended 2026-12-24 (VEN-175) · amended 2026-12-27 (VEN-241) · amended 2026-12-28 (VEN-253)

## Context

`packages/core` was meant to hold domain logic, but `.dependency-cruiser.cjs` kept it free of every import outside itself, including `zod` and `@venuta/db`. `packages/adapters` could not reach the database either. Profile editing (VEN-12) is the first feature with real domain logic and needs validation and database access, so the rules allowed no home for it apart from the oRPC procedures, which are meant to stay thin. The platform will grow several business areas (events, ticketing, networking, community), and they need boundaries before they start to tangle. Paid tickets (VEN-56) then made `event` and a new `order` module import each other's schemas, so the rules also have to say how modules are cut and which way they may depend.

## Decision

### Layers

Three layers, enforced by `pnpm depcruise`:

- **Controller**: oRPC procedures in `apps/web`. They read the session, call core and return the result. They never import repositories.
- **Service**: `packages/core`. It holds business rules and Zod schemas, and may import `@venuta/db` (repositories and types) and pure libraries without I/O that `docs/STACK.md` lists, such as `zod`. It may not import `drizzle-orm`, frameworks (React, TanStack, oRPC, Better Auth) or vendor SDKs. Those stay behind core interfaces implemented in `packages/adapters`, as `Mailer` is.
- **Repository**: `packages/db/src/<module>/<entity>.repository.ts`. Repositories are plain exported functions that take `db` first, with no interfaces or classes, and they own every Drizzle query. A query on a tenant-owned table has one of three access levels, matching the oRPC bases in `apps/web/src/orpc/procedures.ts`:
  - **Org management** (`orgScopedWith`): takes `orgId` as a required parameter and filters by it, so no query can leave it out.
  - **Public** (`pub`): takes no `orgId` and filters to public data, such as Published Events, in its own `WHERE`, so it can return nothing else whoever calls it.
  - **Signed-in Person** (`authed`): takes `personId` and filters to that Person's own rows. A read across all their Orgs, such as home's upcoming Events, takes `orgIds`, which its service reads from that Person's memberships in the same call and never from the client.

`packages/db` also keeps the client, the migrations, the shared column helpers (`columns.ts`) and `schema/index.ts`, which collects every module's tables for Drizzle. Better Auth's adapter in `apps/web` keeps using the schema directly, since it imports schema rather than repositories.

### What the browser may import

Core has two entries. `@venuta/core/rules` holds the schemas, limits and pure functions a form shares with the server, and reaches nothing in `@venuta/db`. The root `@venuta/core` adds the services and is server-only, because importing it pulls the repositories and every Drizzle table into the browser bundle. Browser code imports runtime values only from `@venuta/core/rules`; a service's types, such as `Event`, come from the root with `import type`, which erases at build time.

Two checks enforce this. The `rules-stay-off-the-server` depcruise rule keeps `@venuta/db` unreachable from `rules`, and the web build's import protection (`apps/web/vite.config.ts`) fails when browser code imports the core root, `@venuta/db` or `@venuta/adapters`. `pnpm verify` runs both.

### Modules (a light modular monolith)

- A module is a set of tables and the vocabulary around them. Tables written in one transaction belong to one module, since no transaction spans modules: an Order is created in the same transaction as its Registration, its payment and the seat it holds, so all of them live in `event`. Tables that never share a transaction may split, but only when the new part has its own vocabulary and its own reasons to change. A Refund never shares a transaction with its payment, yet it exists only on one and changes for the same reasons, so it stays beside it in `event`.
- A module has one folder per layer: `packages/core/src/<module>/` and `packages/db/src/<module>/`. The db folder holds the module's schema (`*.schema.ts`) and repositories (`*.repository.ts`). The first module is `identity` (Person, Profile); its Better Auth and Profile tables moved there as a pure file move, with no change to the generated SQL.
- In `identity`, `person` is Better Auth's table: the app never writes it and never displays its name or image; the Profile is what the app shows. A Person exists only once their email is confirmed, so signed in always means confirmed and no feature checks. Signing up is therefore a sign-in with Better Auth's emailed code, which creates the Person, then a name for the Profile and an optional password; Better Auth's password sign-up is off. The app writes one kind of row in Better Auth's other tables: the count of limited emails per recipient (guest tickets, sign-in codes, password resets, invitations), in `verification`. A guest ticket's count commits with the Order or ticket change that will send the email, and a password reset's or invitation's is made under a lock, neither of which Better Auth's own writes can join. `person` keeps the name and photo as given, and the Profile's starting values are cleaned to its rules when it is seeded (`startingProfile`).
- Each module's `index.ts` is its public API: its functions in core, its published views in db. Other modules and `apps/web` import a module only through it, apart from foreign keys to its tables.
- A module owns its data. Only its own core code calls its repositories, and its repositories query only its own tables. Other modules read through its public functions. To show another module's data next to its own rows, a service fetches its page first and then makes one batched call to the owner (ids in, a map out), as `listMembersOfOrg` does.
- When a read must filter, sort or paginate by another module's column, such as tickets ordered by their Event's start, a batched lookup gives the wrong pages. The owner then publishes a narrow Postgres view from `packages/db/src/<module>/index.ts` for other modules' repositories to join, adds it to `schema/index.ts` so a migration creates it, and keeps its tables free to change behind it. Each such view needs the developer's sign-off.
- A db module's tables live in its `tables.ts`. Another module imports them only for foreign keys, from its `*.schema.ts`, and `schema/index.ts` collects them for Drizzle and Better Auth.
- Modules are ranked from the bottom up: `identity`, `organization`, `event`. A module imports, and points foreign keys at, only modules ranked below it, so they never depend on each other in a loop. A new module joins the list at its rank, which may sit between two existing modules. Moving a module below one it imports is an architecture change and needs the developer's sign-off.
- When a lower module's use case needs a higher one, the higher module's service owns it and calls the lower module's public functions. Payments are not a module of their own: an Order's payment lives in `event`, and `event` calls Stripe through the `payments` port, outside the Event's lock. Cancelling an Event is `event.cancelEvent`, which expires the Event's open Checkout Sessions and ends their payments before it cancels.
- A write that spans modules is a sequence of steps, each in its own module's transaction, with an external call such as Stripe's between them where needed. Each step is a guarded write ([ADR 0005](0005-concurrent-writes.md)) that moves state only forward, so a retry or a late webhook repeats nothing and undoes nothing. No `tx` is passed between modules. A step that must not run after a failed one waits for it: when Stripe refuses to expire a session, the Event is not cancelled. The exception is an Org's Stripe account out of reach (`PAYMENT_ACCOUNT_UNREACHABLE`): it can't say whether the session was paid, so the cancel goes ahead and that payment stays pending for a late webhook.
- `images`, `mail` and `payments` in core are infrastructure ports, not modules, and so are `testing` and db's `schema`.
- `depcruise` enforces this. `modules-import-through-index` limits imports between modules to `index.ts` and `tables.ts`, `tables-only-for-foreign-keys` narrows `tables.ts` to `*.schema.ts` and `schema/`, and `repositories-owned-by-module` keeps a module's repositories to its own core code. A repository may not import `schema/` (`repositories-skip-the-schema-list`) and imports the db root only with `import type`, since it re-exports every table as `schema` (`repositories-import-db-root-as-types`). The regexes capture the module name, so new modules need no rule changes beyond the ranked `modules` list at the top of `.dependency-cruiser.cjs`. `modules-import-lower-ranks` enforces the ranking, and `modules-are-ranked` fails a module missing from that list. `no-circular` alone isn't enough: it sees loops between files, and a loop between modules can run through different files.

### Deliberately skipped

- One Postgres schema per module: every table stays in `public`, and ownership is enforced in code.
- An event bus or outbox between modules: a higher module calls a lower one's public functions directly. Add one when a lower module must trigger work above it that has to retry on its own, or that several modules react to.
- A package per module: one `core` and one `db` package, with a folder per module.

Add any of these only when a real constraint needs it.

## Consequences

- Core services are tested against real Postgres (integration), and their pure parts (schemas, rules) are unit-tested. Nothing mocks the database.
- Core depends on Drizzle only indirectly, through repositories. Changing a query never touches a service, and a service never builds SQL.
- Core is no longer free of I/O. A rule that must stay pure is written as a plain function beside the service that calls it.
- A module can later move into its own package or Postgres schema without untangling cross-module queries.
