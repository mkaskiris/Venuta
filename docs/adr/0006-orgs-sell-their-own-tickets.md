# 6. Orgs sell their own tickets; VAT rates are entered, not calculated

Status: accepted 2026-11-22 · amended 2026-11-30 (VEN-56)

Each Org is the seller of its tickets: Stripe Connect direct charges on the Org's own account, so the Org owes the VAT and its account issues receipts, invoices and credit notes, while Venuta is never liable for VAT. The Org's account is a Stripe Accounts v2 account with the full Stripe Dashboard, Stripe collecting its fees and losses, and the merchant configuration: the same model as VEN-55's v1 Standard account, in the API Stripe steers new platforms to (VEN-57). EU VAT on event admission is due where the event takes place, so the organizer enters a rate per Ticket Type (prices include VAT) and we apply it as a free manual Stripe Tax Rate. We dropped Stripe Tax, which charges per transaction and makes every Org register its taxes in Stripe, to calculate what the venue already fixes.

## Consequences

- Online Events sold to consumers owe VAT in the buyer's country; with one entered rate that risk is the Org's, and the form says so.
- Invoices are Stripe post-payment invoices, issued only when the buyer asks, at a per-invoice fee the Org is expected to pay, unconfirmed until VEN-55.
