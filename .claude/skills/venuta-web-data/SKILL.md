---
name: venuta-web-data
description: Venuta's rules for data flow in apps/web. Use when writing or changing a route loader, a TanStack Query query, a list read, or what a form does after a save (cache writes, invalidation, navigation).
---

# Venuta web data

Lessons this codebase learned about loaders, the query cache and mutations. For the library's own API, run the matching `intent load` from `docs/tanstack-skills.md`; this skill holds only what is specific to Venuta.

## After a save, write the cache before you navigate

Put the saved value into the query cache with `queryClient.setQueryData`, then navigate. Prior art: `apps/web/src/routes/profile.tsx` and `apps/web/src/routes/$orgSlug_.settings.tsx`.

**Why:** a page that observes a query cancels its in-flight fetch when it unmounts, and the query reverts to its cached value. So the next page's loader refetch can be cancelled on the way out, and the page shows the old data. VEN-19 shipped this as an intermittent "old Org name after save" that only an e2e test caught.

## Lists are paged and filtered on the server

A list read is a cursor-paged oRPC query that filters in SQL, scoped by `org_id`, with a stable order and a "Load more". Prior art: `invitation.listOfOrg` in `apps/web/src/orpc/router/invitation.ts`, `packages/db/src/organization/invitation.repository.ts`.

**Why:** a library's list endpoint returns every row it holds and stops silently at its default limit (Better Auth: 100), so a client-side filter on top hides live rows once history grows. VEN-14's Members page shipped this before review caught it.
