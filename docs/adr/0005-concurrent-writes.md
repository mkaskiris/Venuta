# 5. Concurrent writes

Status: accepted 2026-11-19 (VEN-45)

## Context

Two people can change the same row at once. Without a rule, the later write silently wins: an admin's save wipes out another admin's edit, or two buyers take the last seat. Writes come in two shapes, and each needs a different guard.

## Decision

1. **An edit from a loaded copy** (a form that saves fields someone read earlier, such as an Event's edit and its Publish / Move to draft): the row gets a `version integer not null default 0` column. The column bumps itself with `$onUpdate` in SQL, so no Drizzle update can forget it, and the row's write functions take `version` as a required parameter, so a write without the check fails to compile. The UPDATE matches `version = $loaded`; when nothing matches, the write returns `fail(code)` per [ADR 0002](0002-expected-failures-are-returned-values.md), and the page offers a Reload. Each successful write returns the new `version`, which the page adopts; a background refetch never changes it. A page that writes one versioned record from several controls sends one write at a time, since a second write sent before the first lands carries the old `version` and is refused.
2. **A change to a count or state** (taking a seat, accepting an invitation): one statement with the condition in its `WHERE`, such as "fewer Registrations than capacity" or "status is pending", returning `fail(code)` when nothing matches. No `version` and no read first: counting rows and then inserting one races.
   Under READ COMMITTED a condition that reads another table's row isn't rechecked when that row changes, so the transaction first locks that row (`SELECT … FOR UPDATE`), always in one order: the Event before its Ticket Types and Registrations.
3. A table gets a `version` the first time a form edits it, never "just in case". A row that also takes counted writes (a Ticket Type's `registered_count`) bumps its `version` in the form's edit only, not with `$onUpdate`: otherwise every Registration would refuse an edit that doesn't conflict.

`updated_at` stays a display and audit timestamp, not a version token: Postgres keeps microseconds and JavaScript only milliseconds.
