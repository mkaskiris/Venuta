# 7. Money is whole minor units; VAT is rounded once per Registration

Status: accepted 2026-12-01 (VEN-58)

Money is a whole number of minor units (cents) in a plain `number`, and percentages are whole basis points (21% is 2100), from the form through oRPC and Postgres to Stripe. Adding and multiplying whole numbers is exact below 2^53, so VAT is the only rounding in Venuta: the VAT inside a price is `price × rate / (10000 + rate)` rounded half up per Registration, and the net is the price minus it, so price = net + VAT always holds. Half up per line item is how Stripe rounds a manual inclusive Tax Rate, so our figures match the receipts and invoices the Org's account issues ([ADR 0006](0006-orgs-sell-their-own-tickets.md)).

## Consequences

- Every listed currency has 2 decimals. A `satisfies Record<Currency, 100>` table makes adding one that doesn't (JPY) fail to compile until this ADR is revisited.
- Typed amounts are read as digits ("12.5" is "12" + "50"), never through a float: `0.29 * 100` is `28.999999999999996`.
- Money columns are `bigint` (Drizzle `mode: 'number'`): a sum of Registrations can pass `integer`'s 21,474,836.47, and the extra bytes cost nothing.
- An Order's total and VAT are the sums of its Registrations'. Checkout gets one line item per paid Registration with quantity 1, since Stripe rounds per line and a quantity-3 line can differ from three rounded tickets by a cent.
- Venuta computes no Stripe fees and no invoice amounts; Stripe's figures win.
- A decimal library or `BigInt` comes in only when a calculation must carry fractions of a cent across steps, such as currency conversion or pro-rating.
