---
name: venuta-review
description: Review a Venuta branch against a fixed point with independent reviewer subagents (Spec, and Correctness on L or risk), then merge and filter their findings into one verdict.
disable-model-invocation: true
argument-hint: "[fixed point, default main] [spec: ticket id or path]"
---

# Venuta review

Independent reviewers, blind to each other, each judging one **axis**. You dispatch them, then merge and filter. The review reports; it never edits.

## 1. Pin the fixed point

Default `main`. Check it resolves (`git rev-parse`) and the diff is non-empty before dispatching anything. Reviewers diff against `git merge-base <fixed point> HEAD`; for an uncommitted change they include the working tree and untracked files. Note the size from `node .claude/skills/venuta-mode/scripts/size.mjs <fixed point>`, and the copy-pasted blocks the diff touches from `node .claude/skills/venuta-review/scripts/duplicates.mjs <fixed point>`.

## 2. Find the spec

In order: a ticket id in the commit messages or branch name (fetch via [tracker.md](../venuta-mode/tracker.md)), a path the user passed, a matching file under `.scratch/`. None found: ask once with ➡️ "no spec, skip the Spec axis".

## 3. Dispatch in parallel

One `venuta-reviewer` per axis, all in a single message. Each brief carries only pointers: the fixed point, the axis file, and the spec location. Reviewers cannot reach Linear, so paste the spec's acceptance criteria, plus any decisions the user made since, into the Spec brief. Paste the duplicated blocks into the Correctness brief (the Spec brief when Correctness doesn't run): a copied rule, query or check is a finding with rule `smell: duplicated logic`, since the copies drift apart; look-alike markup isn't.

| Axis | Brief | Model | When |
|---|---|---|---|
| Spec | [spec.md](spec.md) | Opus, medium | M, L, if a spec exists |
| Correctness | [correctness.md](correctness.md) | Opus, `effort: high` | L, or any risk in [gates.md](../venuta-mode/gates.md) |

The Standards axis ([standards.md](standards.md), `model: sonnet`) is off: Biome, TypeScript and depcruise catch what it found, and it never found anything above P3. Turn it back on, for M and L, when `venuta-retro` finds a standards rule recurring or `CODING_STANDARDS.md` exists.

## 4. Merge

Every review goes through the script, re-checks of a fix included: its "Pre-existing" section is what keeps an old or library-side finding from blocking the branch. Reviewers save their JSON to `.claude/tmp/review/<axis>.json`; clear the folder before dispatching, then run:

```
node .claude/skills/venuta-review/scripts/merge-findings.mjs .claude/tmp/review/*.json
```

The script deduplicates, applies the confidence and quote rules, sorts, and computes the verdict. Then apply judgement the script can't: drop findings that are intentional per the spec or an ADR, and say which you dropped and why.

## 5. Report

The script's output, your drops, and the verdict. Once the PR exists, post the output on it as one comment folded in `<details><summary>Review: <verdict></summary>` (`gh pr comment --body-file`); `venuta-retro` reads it to spot mistakes that recur across PRs. Fixes within the ticket's scope go to a builder without asking, within the retry cap in [gates.md](../venuta-mode/gates.md). A fix that changes scope or behaviour the ticket didn't ask for goes to the user first.
