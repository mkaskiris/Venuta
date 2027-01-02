# Venuta audit checklist

The factory's weekly audit reads this from `main`, and `/venuta-health` uses its Areas on a whole
module. Branch reviews see one diff at a time; both look for what spreads across them.

## Areas

- **Duplicates:** `node .claude/skills/venuta-review/scripts/duplicates.mjs <AUDIT_BASE>` lists
  copy-pasted blocks the window touches. A copied rule, query or check is a finding, since the
  copies drift apart; look-alike markup isn't.
- **Data access:** extra round trips, write-then-read, N+1 queries, independent queries run in
  sequence, missing transactions, a list query with no index behind its filter or sort.
- **Concurrency:** lost updates, double submits, retries that repeat an effect, in every write path
  (core services, oRPC procedures, Better Auth hooks); see ADR 0005.
- **Layering and tenancy:** imports across modules outside their `index.ts`, Better Auth fields shown
  in place of the Profile, a query on a tenant-owned table not scoped by `org_id`, the signed-in
  Person or Published data (ADR 0001).
- **Traps:** Paraglide messages evaluated at module load (the locale freezes), time zone and DST
  handling, error paths that swallow or leak, client state a background refetch can clobber.

Leave out what `pnpm verify` already enforces (Biome, TypeScript, dependency-cruiser, knip).

## Tickets

- Linear team key: `VEN`.
- Title: what a user or developer sees go wrong, in `docs/CONTEXT.md` terms.
- Description: the ticket body in
  [`.claude/skills/venuta-mode/tracker.md`](../.claude/skills/venuta-mode/tracker.md), with the
  file and line in the Decisions or an "Agent notes" section, and the fix's open forks under Open
  questions, since a person triages it before anyone builds it.
