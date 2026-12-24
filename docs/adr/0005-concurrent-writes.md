# 5. Concurrent writes

Status: accepted 2026-11-19 (VEN-45) · amended 2026-12-24

## Context

Two people can change the same row at once. Without a rule, the later write silently wins: an admin's save wipes out another admin's edit, or two buyers take the last seat. A refused write must also say why, and the reason must match the state it was refused on.

Putting each condition in the write's `WHERE` and reading the rows again after nothing matched gets the second part wrong: the second read can see rows changed since the write, and every new refusal reason adds another read.

## Decision

1. **One lock per Event.** Every write to an Event or to the rows under it (Ticket Types, Registrations, Orders) runs in one transaction that first locks the Event row (`SELECT … FOR NO KEY UPDATE`). Writes to one Event take turns; reads never wait, and writes to other Events run alongside. Writes under an Event take the locked Event that only the lock function returns, so a write that skips the lock fails to compile.
2. **Decide in code, under the lock.** With the lock held, the transaction reads the rows its decision needs, decides in code, and either writes or returns `fail(code)` per [ADR 0002](0002-expected-failures-are-returned-values.md). The reason comes from the rows the decision read; nothing is read after a refusal. A write's `WHERE` only picks its rows, so matching nothing means there is no such row. When several reasons apply, the code's order is the answer: Cancelled, then ended, then a stale `version`.
3. **The lock statement reads only the Event's own columns.** When the lock waits for another writer, Postgres rechecks the Event's newest version but keeps the statement's older view of any other row it joins or subqueries. Rows under the Event are read in a later statement, which sees what that writer committed.
4. **No outside call while holding a lock.** A live Stripe read goes before the transaction. When whether to ask depends on stored state, such as whether a Ticket Type's price changes, an unlocked read decides that, and the transaction rechecks everything else. Stripe's answer holds only for the moment it was given, so holding a lock across it would buy nothing.
5. **An edit from a loaded copy** (a form that saves fields someone read earlier, such as an Event's edit and its Publish / Move to draft) sends the `version` it loaded, and the transaction refuses it when the row's `version` differs. The row gets a `version integer not null default 0` column that bumps itself with `$onUpdate` in SQL, so no Drizzle update can forget it, and the row's write functions take `version` as a required parameter, so a write without the check fails to compile. On a refusal the page offers a Reload. Each successful write returns the new `version`, which the page adopts; a background refetch never changes it. A page that writes one versioned record from several controls sends one write at a time, since a second write sent before the first lands carries the old `version` and is refused.
   A Person's Profile and an Org's settings have no `version`: their forms send only the fields the person edited, and when the same field was changed in both places the later save wins (VEN-172).
6. A table gets a `version` the first time a form edits it, never "just in case". A row that also takes counted writes (a Ticket Type's `registered_count`) bumps its `version` in the form's edit only, not with `$onUpdate`: otherwise every Registration would refuse an edit that doesn't conflict.

A write to one row outside any Event that has no refusal reason to report keeps its condition in that row's `WHERE`, in one statement. Storing an Org's Stripe account is one: of two calls at once, the first lands and both return what is stored.

`updated_at` stays a display and audit timestamp, not a version token: Postgres keeps microseconds and JavaScript only milliseconds.
