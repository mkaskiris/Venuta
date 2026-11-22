---
name: venuta-tdd
description: Test-first development for Venuta. Use when building a feature or fixing a bug test-first, choosing test seams, or writing unit, integration or e2e tests.
---

# Venuta TDD

The red → green loop, plus the rules that make its tests worth keeping.

## Every test earns its place

- **Behaviour, not implementation**: test through the public interface, named in `docs/CONTEXT.md` terms ("a Registration over capacity is rejected"). A refactor that keeps behaviour keeps every test green.
- **One purpose per test**: if you can't say what bug it would catch that no other test catches, don't write it.
- **No duplicates**: same behaviour, different inputs → one parameterised test (`it.each` / `test.each`) with a table of cases.
- **Independent expected values**: literals from the spec or a worked example, never recomputed the way the code computes them.
- **Test what can break**: business rules, permission and tenancy checks, persistence and migrations, parsing outside formats, race fixes, retry and fallback paths (force them, e.g. spy on `crypto.getRandomValues`), input bounds the database enforces (lengths, date ranges), and the logic a bug fix changed. Leave out what types already guarantee, trivial logic, copy text, and mocks that only mirror calls.
- **Extend before you add**: when an existing test or table covers the behaviour, add a row or an assertion there. Write a new `it` only when no case fits.
- **Shared arrangement lives in `apps/web/src/testing/<module>.ts`**: a helper that sets up state (publish, cancel, register) goes beside its siblings there, not inside one test file. VEN-41 grew three copies of the same wrapper across two files.
- **No waiting on time**: no sleeps, polling loops, per-test timeouts or retries. Await the promise or event that marks the milestone, or advance fake timers. A flaky test is fixed, never retried.

## Bug fixes

- Logic, data and permission bugs: first the fewest tests that fail on `main` for that reason, then the fix.
- Purely visual bugs (spacing, colour, alignment): before/after screenshots are the proof, with no test.

## The pyramid

| Level | What | Where | How many |
|---|---|---|---|
| **Unit** | Pure `core` logic, no I/O | `packages/core` | Most |
| **Integration** | `core` with real Postgres through `packages/db`, oRPC procedures, adapters | `packages/*`, `apps/web` | Some: each seam that crosses I/O |
| **E2E** | Critical user journeys in the browser (Playwright), per `venuta-e2e` | `apps/web/e2e` | Few: L work only |

Push each test to the lowest level that can catch its bug.

## Mocking

- **Prefer in-memory implementations** of `core` interfaces (`Mailer` and later `JobQueue`, `FileStore`) over mock libraries; they assert on what was sent, not on calls.
- **Mock true external boundaries** when there is no in-memory version: Stripe, the network, the clock (`vi.useFakeTimers`), randomness.
- **Never mock** your own modules or the database.

## Seams

The ticket's acceptance criteria name the seams. When one doesn't, report a proposal as a design question: each seam, its pyramid level, and a line on what it catches and misses, with ➡️ your suggestion. Prefer existing seams and the highest one that reaches the behaviour. For the shape of a new interface, the global `codebase-design` skill has the vocabulary.

## The loop

- **Red first**: write one failing test, watch it fail for the right reason, then write only enough code to pass.
- **Vertical slices**: one seam, one test, one minimal implementation per cycle. Each test is a **tracer bullet**: let what the last cycle taught you shape the next.
- **Refactor at review**, not inside the loop.
