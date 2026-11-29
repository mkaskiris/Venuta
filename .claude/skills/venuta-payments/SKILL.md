---
name: venuta-payments
description: Venuta's lessons on Stripe Connect. Use when calling the Stripe API, or changing the Payments port, its Stripe adapter or a Stripe webhook.
---

# Venuta payments

What bit Venuta in Stripe test mode. For the API itself, read Stripe's docs; the Paid tickets spec and ADR 0006 hold the decisions.

- **Accounts:** run charges only on connected accounts this platform controls (`controller.type: application`). An account with `controller.type: account` was connected by OAuth and belongs to someone else; read its `controller` before using any existing account.
- **Accounts v2:** v1 refuses the platform as losses collector and points to v2; Venuta's accounts are v2 (`v2.core.accounts`, `v2.core.accountLinks`).
- **Creating:** a v2 full-dashboard account needs `identity.country` and the merchant configuration up front; without the merchant configuration Stripe refuses `dashboard`, and without a country it refuses the merchant configuration.
- **Reading:** v2 rejects `include[]=…`; it needs indexed params (`include[0]=configuration.merchant`). The SDK sends them right; mind it in curl.
- **Fixture emails:** an account email that an existing Stripe login uses (such as Stripe's sample `testaccount@example.com`) makes onboarding demand that stranger's 2FA; give each fixture a unique email.
- **Onboarding test data:** verification code `000000`, date of birth 1901-01-01, address line `address_full_match`.
- **Onboarding:** a full-dashboard account makes its owner create a real Stripe login with real 2FA; Stripe's test phone number is refused. Ask the developer for a pre-onboarded test account (they keep it as `STRIPE_TEST_CONNECTED_ACCOUNT` in `apps/web/.env.local`).
- **Hosted pages:** a Checkout Session can't be paid through the API. Pay it with a Playwright script on the session URL (the repo's Playwright, card `4242 4242 4242 4242`); ask the developer to pay only when that fails.
- **Key:** the test key has an IP allowlist. A 401 "does not allow requests from your IP address" means the developer adds this machine's IP in the Stripe dashboard; don't switch keys.
