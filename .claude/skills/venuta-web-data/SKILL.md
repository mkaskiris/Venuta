---
name: venuta-web-data
description: Venuta's rules for data flow in apps/web. Use when writing or changing a route loader, a TanStack Query query, or what a form does after a save (cache writes, invalidation, navigation).
---

# Venuta web data

Lessons this codebase learned about loaders, the query cache and mutations. For the library's own API, run the matching `intent load` from `docs/tanstack-skills.md`; this skill holds only what is specific to Venuta.

## After a save, write the cache before you navigate

Put the saved value into the query cache with `queryClient.setQueryData`, then navigate. Prior art: `apps/web/src/routes/profile.tsx` and `apps/web/src/routes/$orgSlug_.settings.tsx`.

**Why:** a page that observes a query cancels its in-flight fetch when it unmounts, and the query reverts to its cached value. So the next page's loader refetch can be cancelled on the way out, and the page shows the old data. VEN-19 shipped this as an intermittent "old Org name after save" that only an e2e test caught.
