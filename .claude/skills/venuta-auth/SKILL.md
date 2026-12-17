---
name: venuta-auth
description: Venuta's lessons on Better Auth and its organization plugin. Use when changing apps/web/src/auth/auth.server.ts, an auth email, or an Org, Member or invitation flow.
---

# Venuta auth

Gotchas Better Auth's docs don't show, read from its source in `node_modules/better-auth/dist`. For the default flow itself, read that source; this skill holds only what bit Venuta.

## Plugin list endpoints aren't lists you can show

`list-invitations`, `list-user-invitations` and friends return every row in every status, unordered, and stop silently at the adapter's default limit of 100 (`defaultFindManyLimit`, in `@better-auth/core`). Read lists through our own paged oRPC query instead: see `venuta-web-data`, "Lists are paged and filtered on the server".

## Email callbacks swallow errors

The plugin runs `sendInvitationEmail` through `runInBackgroundOrAwait` (`context/create-context.mjs`), which catches and logs. A throwing `Mailer` never fails the request, so the UI can't learn the send failed. Venuta accepts this for invitations; anything that must report a failed send needs its own procedure.

## Hooks run after the plugin's own side effects

With `cancelPendingInvitationsOnReInvite`, the plugin cancels the old invitation before `beforeCreateInvitation` runs, so a hook that refuses the new one still leaves the old one cancelled. Check the order in `plugins/organization/routes/` before relying on a hook to guard a write.
