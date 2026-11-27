# 2. Expected failures are returned values

Status: accepted 2026-11-16 (VEN-26)

## Context

Some business rules fail in a way the person should see and act on, such as "That person is already a Member". The app had no agreed way to carry such a failure from the database to the form. Without one, each feature invents its own, and a forgotten case reaches the person as a generic 500. Bugs are a different thing: nobody can act on them, they are logged on the server (VEN-26), and the person sees a generic message.

## Decision

### Returned, not thrown

An expected business failure is a return value with a typed reason. Only bugs are thrown.

- `packages/db/src/result.ts` owns the codes and the result type: `BusinessErrorCode` (a union of string literals), `Result<T, R extends BusinessErrorCode = never>` (`{ ok: true; value: T } | { ok: false; reason: R }`), and the `ok(value)` and `fail(reason)` constructors. It lives in db, the lowest layer, so repositories, services and the web app share one list.
- Every repository and service function that can fail in an expected way declares an explicit return type, such as `Promise<Result<Member, 'ALREADY_MEMBER'>>`.
- A repository reports an expected constraint outcome (a unique violation) by inserting with on-conflict-do-nothing and returning `fail(code)` when no row comes back. It never catches other database errors. A pre-check in core is only for rules no constraint enforces, since check-then-insert races.

### One catalog in the web app

- `apps/web/src/lib/business-errors.ts` gives each code a client-error status and a client-safe message, checked with `satisfies BusinessErrorCatalog<BusinessErrorCode>`. A missing, extra or misspelt entry, or a non-client status, fails to compile.
- A procedure declares only the errors it can fail with: `.errors(errorsFor('ALREADY_MEMBER'))`. Its handler returns `orThrow(result, errors)`, which returns the value or throws the declared, typed oRPC error for the reason.
- `orThrow` requires the declared errors to cover every reason in the result's type. When a service gains a reason, every procedure that calls it fails to compile until it declares it.
- The catalog's message is what the person sees: the mutation's inline destructive `Alert` shows a business error's message, and the generic "something went wrong" text for anything else.

### Deliberately skipped

- Retrofitting existing code. The catalog starts empty; the first feature that needs a business error adds the first code.
- RFC 9457 Problem Details. The oRPC error wire format stays.
- A global mutation error handler. Each form owns its `Alert`.

## Consequences

- The compiler, not review, catches a typo, a reason with no catalog entry, an entry for no reason, a 5xx status, and a procedure that doesn't declare a reason its service returns (`apps/web/src/lib/business-errors.test.ts`).
- The server's error log lists only bugs: a declared business error is an `ORPCError`, which is not logged.
- Repository and service signatures grow a `Result` wherever a rule can fail, and callers unwrap it explicitly.
