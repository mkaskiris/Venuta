---
name: venuta-debug
description: Diagnosis loop for hard Venuta bugs and performance regressions - build a tight red feedback loop before any theory, then hypothesise, instrument, fix and clean up.
disable-model-invocation: true
argument-hint: <symptom>
---

# Venuta debug

You drive this on Opus (medium, high once it resists). `venuta-scout` runs loops and reads logs; the reasoning stays with you.

**Redact** every secret in commands and output you show: `<REDACTED>`. Build loops on env vars.

## 1. Build a feedback loop

This is the skill: with a **tight** loop that goes **red** on this bug, the rest is mechanical. Try, roughly in order:

1. A failing **Vitest** test at the seam that reaches the bug.
2. **curl** against `pnpm --filter @venuta/web dev` (localhost:3000).
3. A **Playwright** script asserting on DOM, console or network.
4. **Replay** a captured payload (webhook body, request) through the code path.
5. **`git bisect run`** with the loop, when it worked at a known commit.
6. A **property loop** (many random inputs) for "sometimes wrong".

Flaky? Raise the reproduction rate (loop 100×, pin time and seeds) until it's debuggable. No loop possible? Stop, list what you tried, and ask for access, a redacted artifact (log, HAR), or permission to add instrumentation.

**Done when** you can name one command, already run with its output shown, that is red on the user's exact symptom, deterministic, fast (seconds) and runnable unattended. No such command, no Phase 2.

## 2. Reproduce and minimise

Confirm it's the user's symptom, not a neighbouring one. Then cut inputs, callers, config and data one at a time until **every remaining element is load-bearing**.

## 3. Hypothesise

3–5 ranked, **falsifiable** hypotheses: "If X is the cause, changing Y makes it disappear." Show the list with ➡️ the one you'll test first; proceed if the user is away.

## 4. Instrument

One probe per prediction, one variable at a time. Debugger first, then targeted logs tagged `[DEBUG-xxxx]`. Performance: measure a baseline first (timing, query plan), then bisect.

## 5. Fix with a regression test

Turn the minimised repro into a failing test at a seam that exercises the real bug pattern (`venuta-tdd`). Watch it fail, fix, watch it pass, re-run the original loop. No correct seam? That is a finding: report it.

## 6. Clean up

- [ ] Original loop is green.
- [ ] Regression test passes, or the missing seam is reported.
- [ ] `git grep -n "\[DEBUG-"` returns nothing.
- [ ] Throwaway harnesses deleted.
- [ ] The confirmed hypothesis is in the commit message.
