---
name: venuta-payments
description: Venuta's lessons on Stripe Connect. Use when calling the Stripe API, or changing the Payments port, its Stripe adapter or a Stripe webhook.
---

# Venuta payments

What bit Venuta in Stripe test mode. For the API itself, read Stripe's docs; the Paid tickets spec and ADR 0006 hold the decisions.

- **Accounts:** run charges only on connected accounts this platform controls (`controller.type: application`). An account with `controller.type: account` was connected by OAuth and belongs to someone else; read its `controller` before using any existing account.
- **Onboarding:** a full-dashboard Standard account makes its owner create a real Stripe login with real 2FA; Stripe's test phone number is refused. Ask the developer for a pre-onboarded test account (they keep it as `STRIPE_TEST_CONNECTED_ACCOUNT` in `apps/web/.env.local`).
- **Hosted pages:** a Checkout Session can't be paid through the API. Pay it with a Playwright script on the session URL (the repo's Playwright, card `4242 4242 4242 4242`); ask the developer to pay only when that fails.
- **Key:** the test key has an IP allowlist. A 401 "does not allow requests from your IP address" means the developer adds this machine's IP in the Stripe dashboard; don't switch keys.
