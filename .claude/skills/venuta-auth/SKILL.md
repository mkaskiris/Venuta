---
name: venuta-auth
description: Venuta's lessons on Better Auth and its organization plugin. Use when changing apps/web/src/auth/auth.server.ts, an auth email, or an Org, Member or invitation flow.
---

# Venuta auth

Gotchas Better Auth's docs don't show, read from its source in `node_modules/better-auth/dist`. For the default flow itself, read that source; this skill holds only what bit Venuta.

## An account exists only once its email is confirmed

Signed in means confirmed, so no feature checks. Signing up is a sign-in with an emailed code, which creates the Person already confirmed, then an optional password through `password.set`. Keep `disableSignUp` on for `emailAndPassword`: password sign-up saves the password before anyone proves the address, and confirming by link or code afterwards keeps it, so whoever signed up with someone else's address could sign in to the owner's account.

`password.set` takes the session's age as the time since the code, because a Person without a password can only have signed in with one. A sign-in method without a code or password, such as Google, breaks that: decide then whether it may set a password.

## Reading a code deletes every expired one

`findVerificationValue` clears all expired rows of `verification`, whoever they belong to. A test file that signs in with codes while its clock is moved forward deletes the codes of files running beside it, so it calls `isolateDatabase()` (`apps/web/src/testing/db.ts`).

## Plugin list endpoints aren't lists you can show

`list-invitations`, `list-user-invitations` and friends return every row in every status, unordered, and stop silently at the adapter's default limit of 100 (`defaultFindManyLimit`, in `@better-auth/core`). Read lists through our own paged oRPC query instead: see `venuta-web-data`, "Lists are paged and filtered on the server".

## Email callbacks swallow errors

The plugin runs `sendInvitationEmail` through `runInBackgroundOrAwait` (`context/create-context.mjs`), which catches and logs. A throwing `Mailer` never fails the request, so the UI can't learn the send failed. Venuta accepts this for invitations; anything that must report a failed send needs its own procedure.

## Hooks run after the plugin's own side effects

With `cancelPendingInvitationsOnReInvite`, the plugin cancels the old invitation before `beforeCreateInvitation` runs, so a hook that refuses the new one still leaves the old one cancelled. Check the order in `plugins/organization/routes/` before relying on a hook to guard a write.
