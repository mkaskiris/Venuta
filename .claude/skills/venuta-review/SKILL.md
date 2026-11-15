---
name: venuta-review
description: Review a Venuta branch against a fixed point with independent reviewer subagents (Standards, Spec, and Correctness on L), then merge and filter their findings into one verdict.
disable-model-invocation: true
argument-hint: "[fixed point, default main] [spec: ticket id or path]"
---

# Venuta review

Independent reviewers, blind to each other, each judging one **axis**. You dispatch them, then merge and filter. The review reports; it never edits.

## 1. Pin the fixed point

Default `main`. Check it resolves (`git rev-parse`) and the diff is non-empty before dispatching anything. Reviewers diff against `git merge-base <fixed point> HEAD`; for an uncommitted change they include the working tree and untracked files. Note the size from `node .claude/skills/venuta-mode/scripts/size.mjs <fixed point>`.

## 2. Find the spec

In order: a ticket id in the commit messages or branch name (fetch via [tracker.md](../venuta-mode/tracker.md)), a path the user passed, a matching file under `.scratch/`. None found: ask once with ➡️ "no spec, skip the Spec axis".

## 3. Dispatch in parallel

One `venuta-reviewer` per axis, all in a single message. Each brief carries only pointers: the fixed point, the axis file, and the spec location. Reviewers cannot reach Linear, so paste the spec's acceptance criteria, plus any decisions the user made since, into the Spec brief.

| Axis | Brief | Model | When |
|---|---|---|---|
| Standards | [standards.md](standards.md) | `model: sonnet`, medium | M, L |
| Spec | [spec.md](spec.md) | Opus, medium | M, L, if a spec exists |
| Correctness | [correctness.md](correctness.md) | Opus, `effort: high` | L |

## 4. Merge

Every review goes through the script, re-checks of a fix included: its "Pre-existing" section is what keeps an old or library-side finding from blocking the branch. Reviewers save their JSON to `.claude/tmp/review/<axis>.json`; clear the folder before dispatching, then run:

```
node .claude/skills/venuta-review/scripts/merge-findings.mjs .claude/tmp/review/*.json
```

The script deduplicates, applies the confidence and quote rules, sorts, and computes the verdict. Then apply judgement the script can't: drop findings that are intentional per the spec or an ADR, and say which you dropped and why.

## 5. Report

The script's output, your drops, and the verdict. Fixes go back to a builder only when the user says so, within the retry cap in [gates.md](../venuta-mode/gates.md).
