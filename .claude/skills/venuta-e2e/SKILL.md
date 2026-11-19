---
name: venuta-e2e
description: Venuta's rules for Playwright specs in apps/web/e2e. Use when writing or changing an e2e spec, or when its screenshots and GIFs become PR evidence.
---

# Venuta e2e

A spec proves one feature in the browser, and its `shot()` calls become the PR's evidence (`.claude/skills/venuta-mode/scripts/pr-screenshots.mjs`, which makes a GIF and screenshots per test). Evidence that starts at sign-up buries the feature, so every test shows only the feature.

- **Set up through the API.** `e2e/arrange.ts` signs Persons up and in, creates Orgs and adds Members through `/api/auth`. Extend it when a test needs new state. Drive the UI only for the journey under test.
- **First `shot()` after setup**, on the first screen of the feature.
- **One test per role or state** (owner, admin, staff, non-member, signed out), each titled as the behaviour it proves. The title names its GIF and screenshots.
- **Own client IP per Person** (`newClientIp`, `signInPage`), so reruns aren't rate limited.
- **Hydrate before the first click.** On a server-rendered page, navigate with `gotoHydrated` (`e2e/session.ts`); a click before React hydrates does nothing.

Prior art: `e2e/org-settings.spec.ts`. Sign-up is the journey in `sign-up.spec.ts`, so that spec alone drives sign-up through the UI.
