---
name: venuta-e2e
description: Venuta's rules for Playwright specs in apps/web/e2e. Use when writing or changing an e2e spec, or when recording screenshots or video of a change for the user.
---

# Venuta e2e

A spec proves one feature in the browser, and its `shot()` calls become the before and after [stills](../venuta-mode/playbooks/shipping.md#stills) the user reviews. Stills that start at sign-up bury the feature, so every test shows only the feature.

- **Set up through the API.** `e2e/arrange.ts` signs Persons up and in, creates Orgs and adds Members through `/api/auth`. Extend it when a test needs new state. Drive the UI only for the journey under test.
- **First `shot()` after setup**, on the first screen of the feature.
- **One `shot()` per visible acceptance criterion**, taken when the screen shows it: the refusal message, the disabled button, the new state. A criterion a person can see needs a spec even when an oRPC test covers it. The stills in order walk through the feature.
- **Fully loaded before each `shot()`.** Wait for what the still must show, in the viewport. Playwright counts a transparent element as visible, so on a page that fades in (Stripe Checkout) wait for its opacity too: `checkoutLoaded` in `e2e/checkout.spec.ts`.
- **Same step names before and after.** Stills pair by `shot()` name, so keep a step's name when the screen changes.
- **`@motion` only for motion or timing** (`test(title, { tag: '@motion' }, …)`): the user gets its video, and each `shot()` lingers so the video can be followed.
- **One test per role or state** (owner, admin, staff, non-member, signed out), each titled as the behaviour it proves. The title names its screenshots.
- **Own client IP per Person** (`newClientIp`, `signInPage`), so reruns aren't rate limited.
- **Cover the ordinary case and the awkward one.** Run the journey on an Event with default settings as well as the special one, with a mouse as well as touch, and with the longest real value ("10:30 AM GMT+10:30", not "8:00 AM GMT+1"). Check that a layout assertion can fail: `toBeVisible` passes on cut-off text, and a dialog scrolls on its own, apart from the page.
- **Safari** when a change relies on animation, canvas, `<dialog>` or container units: `pnpm --filter @venuta/web e2e:webkit <spec>` runs it in Safari's engine, from Docker. CI runs Chromium only. These failures there are the test's, not the app's: a touch swipe through `newCDPSession`; waiting for `document.fonts.ready` while a request is held; arrow keys that should wrap around native radios; a time zone's older name (Asia/Calcutta, where Safari says Asia/Kolkata); and Stripe Checkout, which stays blank.
- **Hydrate before the first step.** On a server-rendered page, navigate with `gotoHydrated` and reload with `reloadHydrated` (`e2e/session.ts`). Before React hydrates, typing and swiping are lost, and a click is only played back later (`src/components/early-presses.ts`), so an assertion about its immediate effect fails.

Prior art: `e2e/org-settings.spec.ts`. Creating an account is the journey in `sign-up.spec.ts` (code, then a password) and `sign-in-code.spec.ts` (code alone), so other specs arrange signed-in Persons without it, unless signing in mid-flow is part of their own journey, as in the guest checkout in `checkout.spec.ts`.
