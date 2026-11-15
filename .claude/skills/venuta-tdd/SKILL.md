---
name: venuta-tdd
description: Test-first development for Venuta. Use when building a feature or fixing a bug test-first, choosing test seams, or writing unit, integration or e2e tests.
---

# Venuta TDD

The red → green loop, plus the rules that make its tests worth keeping. First version: refine it as the codebase teaches us.

## Every test earns its place

- **Behaviour, not implementation**: test through the public interface, named in `docs/CONTEXT.md` terms ("a Registration over capacity is rejected"). A refactor that keeps behaviour keeps every test green.
- **One purpose per test**: if you can't say what bug it would catch that no other test catches, don't write it.
- **No duplicates**: same behaviour, different inputs → one parameterised test (`it.each` / `test.each`) with a table of cases.
- **Independent expected values**: literals from the spec or a worked example, never recomputed the way the code computes them.

## The pyramid

| Level | What | Where | How many |
|---|---|---|---|
| **Unit** | Pure `core` logic, no I/O | `packages/core` | Most |
| **Integration** | `core` with real Postgres through `packages/db`, oRPC procedures, adapters | `packages/*`, `apps/web` | Some: each seam that crosses I/O |
| **E2E** | Critical user journeys in the browser (Playwright) | `apps/web` | Few: L work only |

Push each test to the lowest level that can catch its bug.

## Mocking

- **Prefer in-memory implementations** of `core` interfaces (`Mailer` and later `JobQueue`, `FileStore`) over mock libraries; they assert on what was sent, not on calls.
- **Mock true external boundaries** when there is no in-memory version: Stripe, the network, the clock (`vi.useFakeTimers`), randomness.
- **Never mock** your own modules or the database. Integration tests use real Postgres in a rolled-back transaction or a per-worker database.

## Seams

Before the first test, propose the seams in one question: each seam, its pyramid level, and a line on what it catches and misses, with ➡️ your suggestion. Prefer existing seams and the highest one that reaches the behaviour. For the shape of a new interface, the global `codebase-design` skill has the vocabulary.

## The loop

- **Red first**: write one failing test, watch it fail for the right reason, then write only enough code to pass.
- **Vertical slices**: one seam, one test, one minimal implementation per cycle. Each test is a **tracer bullet**: let what the last cycle taught you shape the next.
- **Refactor at review**, not inside the loop.
