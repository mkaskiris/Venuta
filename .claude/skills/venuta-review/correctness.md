# Axis: Correctness

Will this code break? Hunt for defects the other axes don't look for.

Apply the [impact policy](findings.md) before exploring edge cases. Read the scoped diff and enough surrounding code to follow each changed path end to end. Look for:

- **Logic**: off-by-one, wrong conditions, unhandled null or empty, error paths that swallow or leak.
- **Tenancy and access**: a query or procedure reachable across orgs, a missing permission check.
- **Data**: an edited merged migration (add a new one instead), non-idempotent writes, lost updates, missing transactions, a repository write that makes its caller read the row back instead of returning it with `RETURNING` (a read-back to tell why nothing was written, not found or a conflict, is fine), an UPDATE joined to a parent that can match more than one target row, two references that must agree (a Registration's Event and its Ticket Type's Event) without one composite FK.
- **Time**: naive dates, wrong time zone, DST edges.
- **Concurrency**: races between requests, double submits, retries that duplicate effects.
- **Security**: injection, unvalidated input at the boundary, secrets in code or logs.
- **Email to a typed address** (reset, invite, sign-in code): capped per recipient address alone (a key that also holds the sender or the Org is multiplied by whoever creates more of them), with the email counted under a lock before it is sent, and taken back if the send fails (`sendWithinLimit`).

Prove what you can: a failing test or command output earns confidence 100. Output: [findings.md](findings.md).
