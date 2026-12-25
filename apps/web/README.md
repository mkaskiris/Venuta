# @venuta/web

The web app and its API. The [root README](../../README.md) has the setup steps.

## Environment variables

Code reads only environment variables. The repo's `mise.toml` loads the root
`.env.local` into every command run through a mise shim, such as `pnpm`. mise
refuses an untrusted `mise.toml`, and then every `pnpm` call fails, so trust your
checkout and worktree folders once in `~/.config/mise/config.toml`:

```toml
[settings]
trusted_config_paths = ["~/Projects/venuta", "~/.t3/worktrees/Venuta"]
```

Without mise, load the file yourself: `set -a; . ./.env.local; set +a`.

## Worktrees

In a linked worktree, run `node scripts/worktree.mjs setup` from its root instead
of the root README's setup steps, then `pnpm dev`. It copies the main checkout's
`.env.local` with a database and app port of its own, on the same Docker services.
`node scripts/worktree.mjs drop` removes that database when you are done.

## Better Auth tables

Better Auth's tables (Person, sessions, accounts, and the organization plugin's
Org, Member and invitation) are hand-written Drizzle tables in
`packages/db/src/<module>/*.schema.ts`, passed to the Drizzle adapter in
`src/auth/auth.server.ts`. Don't use `@better-auth/cli generate` or `migrate`. After
changing a table or adding a plugin, update the Drizzle schema to match, then:

```bash
pnpm db:generate   # writes a migration to packages/db/drizzle
pnpm db:migrate
```
