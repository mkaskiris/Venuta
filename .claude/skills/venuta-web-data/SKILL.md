---
name: venuta-web-data
description: Venuta's rules for data flow in apps/web. Use when writing or changing a route loader, a TanStack Query query, a list read, an oRPC procedure or middleware, or what a form does during or after a save (pending controls, cache writes, invalidation, navigation).
---

# Venuta web data

Lessons this codebase learned about loaders, the query cache and mutations. For the library's own API, run the matching `intent load` from `docs/tanstack-skills.md`; this skill holds only what is specific to Venuta.

## After a save, write the cache before you navigate

Put the saved value into the query cache with `queryClient.setQueryData`, then navigate. Prior art: `apps/web/src/routes/profile.tsx` and `apps/web/src/routes/orgs/$orgSlug_/settings.tsx`.

After each `setQueryData` for a save, call `restartFetch` (`apps/web/src/lib/restart-fetch.ts`) with the same key: a refetch already in flight may have read the data before the save, and would overwrite it.

**Why:** a page that observes a query cancels its in-flight fetch when it unmounts, and the query reverts to its cached value. So the next page's loader refetch can be cancelled on the way out, and the page shows the old data. The bug is intermittent, and only an e2e test catches it.

## Let a page refetch stale data when it opens

Leave `refetchOnMount` at its default. The 30-second `staleTime` in `apps/web/src/integrations/tanstack-query/query-client.ts` already spares a second fetch of what the loader just loaded. The pages that still set `refetchOnMount: false` aren't prior art.

**Why:** when the loader's fetch is cancelled, the query reverts to its old data, and with the option off the page never corrects it. Seen on the dev server, where StrictMode unmounts the page once and cancels a hover preload's fetch.

## Cross-cutting procedure behaviour goes in middleware on `base`

A procedure has three callers: `/api/rpc` (the app's client), `/api` (REST) and, during server rendering, an in-process client (`apps/web/src/orpc/client.ts`) that bypasses both HTTP handlers. Logging, auth and anything else every call needs goes in middleware on `base` in `apps/web/src/orpc/procedures.ts`, which all three pass through.

**Why:** code placed in the two HTTP handlers never runs for a server-rendered loader, so a bug logged there goes unlogged when the page renders on the server.

## Submit what the person saw

A query refetches under an open form, an Order step or a confirm dialog. Copy what the person acts on into state when they see or pick it (values, the time zone they typed in, picks with their times), and submit that copy. When the live data no longer matches, the server refuses, the page shows what changed, and the person decides again; keep their picks meanwhile. Prior art: `seen` in `apps/web/src/modules/event/order-sessions.tsx`, `SESSION_MOVED` and `EVENT_CONFLICT` in `ticket-order.ts` beside it.

Test it by changing the data elsewhere while the page is open, then submitting.

**Why:** reading live query data at submit sends something nobody agreed to: an Order for a day the Event had lost, a sale period shifted by a time-zone change.

## Lists are paged and filtered on the server

A list read is a cursor-paged oRPC query that filters in SQL, scoped by `org_id`, with a stable order and a "Load more". `packages/db/src/paging.ts` holds the order, the cursor and the page (`pageOrder`, `toPage`); use it rather than writing your own. Prior art: `invitation.listOfOrg` in `apps/web/src/modules/organization/invitation.router.ts`, `packages/db/src/organization/invitation.repository.ts`.

**Why:** a library's list endpoint returns every row it holds and stops silently at its default limit (Better Auth: 100), so a client-side filter on top hides live rows once history grows.

## A state change with its own side effects gets its own procedure

A transition that cascades or emails (cancelling an Event cancels its Registrations and emails attendees) gets its own core function and oRPC procedure. The generic status procedure stays for moves that only change the status. Prior art: `event.cancel` beside `event.changeStatus` in `apps/web/src/modules/event/event.router.ts`.

**Why:** as a branch inside `changeStatus`, cancel would widen the Result type for every move, return its fields empty to every other caller, and put its emails in the generic procedure.

## A failed mutation shows an inline Alert

Each mutation shows its own inline destructive `Alert`: a business error's message when the procedure declared the error (`isDefinedError` from `@orpc/client`), the generic "something went wrong" text for anything else. There is no global mutation error handler. Business errors are returned as `Result`s and declared per procedure from the catalog in `apps/web/src/lib/business-errors.ts` (`errorsFor`, `orThrow`); see [ADR 0002](../../../docs/adr/0002-expected-failures-are-returned-values.md).

**Why:** only the form knows where its error belongs, and a catalog the compiler checks means a business failure can't reach the person as a generic 500.

## A control stays focusable while it saves

While something saves or loads, give the `Button` that started it `working` (`pending` plus a spinner), any other `Button` that must wait `pending`, and a field `readOnly`. A dialog takes `pending` on `DialogContent`, which blocks the ✕, Escape and a press outside. A select has no `readOnly`: give it `aria-disabled` and ignore the pick in `onChange`, as the role on `apps/web/src/routes/orgs/$orgSlug_/members.tsx` does. `disabled` is for controls that are unavailable for another reason, such as sold out.

**Why:** a browser takes the focus away from a disabled control, so someone on a keyboard or a screen reader loses their place on every save.

## Every page chooses `ssr`

Each page route sets `ssr` explicitly. Ask "is there any point in server rendering it?": `true` for public, shareable pages (first paint, link previews, SEO), `'data-only'` for signed-in and form pages, which is the default answer. `pnpm check:ssr` fails on a page without it.

**Why:** runtime `Intl` data, such as the time-zone list, differs between Node and the browser, so a server-rendered form mismatches on hydration.
