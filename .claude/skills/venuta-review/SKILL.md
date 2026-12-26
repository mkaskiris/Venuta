---
name: venuta-review
description: Review a Venuta branch against a fixed point with independent reviewers: one covering Spec and Correctness on S and M, separate ones on L or risk. Ends in one verdict.
disable-model-invocation: true
argument-hint: "[fixed point, default main] [spec: ticket id or path]"
---

# Venuta review

Independent reviewers judge two **axes**, Spec and Correctness. You dispatch them and act on the verdict. The review reports; it never edits.

S and M without a risk in [gates.md](../venuta-mode/gates.md) get [one review](#one-review) of both axes, as do docs that cut content. L, or any risk, gets [two reviewers](#3-dispatch-in-parallel), blind to each other. Steps 1 and 2 come first either way.

## 1. Pin the fixed point

Default `main`. Check it resolves (`git rev-parse`) and the diff is non-empty before dispatching anything. Reviewers diff against `git merge-base <fixed point> HEAD`; for an uncommitted change they include the working tree and untracked files. Note the size from `node .claude/skills/venuta-mode/scripts/size.mjs <fixed point>`, and the copy-pasted blocks the diff touches from `node .claude/skills/venuta-review/scripts/duplicates.mjs <fixed point>`.

## 2. Find the spec

In order: a ticket id in the commit messages or branch name (fetch via [tracker.md](../venuta-mode/tracker.md)), or a path the user passed. None found: ask once with ➡️ "no spec, skip the Spec axis".

## One review

Dispatch one reviewer on the `venuta-reviewer` assignment in [models.json](../venuta-mode/models.json), per the [dispatch rules](../venuta-mode/orchestrating.md#dispatch). Its only role brief is the factory's `venuta-factory/factory/agents/review.md` (in the checkout beside this repo's main one); `.claude/agents/venuta-reviewer.md` covers a single axis, so it is for two reviewers. The factory's brief applies [`.machinist/review.md`](../../../.machinist/review.md). The brief carries the branch, the ticket's text with its Decisions, your assumptions, and a control directory, `.claude/tmp/review/`, cleared first.

- `accepted`: carry its summary into the PR body's `## Review`, with the blockers it raised and the commits that fixed them.
- `revision_needed`: before fixing, save the reviewed commit as `review-base` and rename `review.json` to `first-review.json`, both in the control directory. Fix the blockers yourself, then send it for re-review as "after revise", keeping the directory as it is, so it judges only the fix. Stay within the [retry cap](../venuta-mode/gates.md#retry-cap).
- `human_decision_needed`: ask the user, with ➡️ your answer.

Steps 3 to 5 are for two reviewers.

## 3. Dispatch in parallel

For a re-review, pass the prior blockers and reviewed commit (or the exact fix patch for uncommitted work) before clearing the findings folder. Use only the fix diff and relevant context. Apply [Impact](findings.md) throughout, including when briefing other review agents.

One `venuta-reviewer` per axis, all in a single message. Each brief carries only pointers: the fixed point, the axis file, and the spec location. Reviewers cannot reach Linear, so paste the spec's acceptance criteria, plus any decisions the user made since, into the Spec brief. Paste the duplicated blocks into the Correctness brief (the Spec brief when Correctness doesn't run): report duplicated logic only when it causes a concrete problem under the impact policy.

Use the [interactive assignments](../venuta-mode/models.json) and [dispatch rules](../venuta-mode/orchestrating.md#dispatch) for both axes. Both use the `venuta-reviewer` brief.

| Axis | Brief | Role | When |
|---|---|---|---|
| Spec | [spec.md](spec.md) | `venuta-reviewer-spec` | If a spec exists |
| Correctness | [correctness.md](correctness.md) | `venuta-reviewer-correctness` | Always |

## 4. Merge

Every review goes through the script, re-checks of a fix included: its "Pre-existing" section is what keeps an old or library-side finding from blocking the branch. Reviewers save their JSON to `.claude/tmp/review/<axis>.json`; clear the folder before dispatching, then run:

```
node .claude/skills/venuta-review/scripts/merge-findings.mjs .claude/tmp/review/*.json
```

The script deduplicates, applies the confidence and quote rules, sorts, and computes the verdict. Then apply judgement the script can't: drop findings that are intentional per the spec or an ADR, and say which you dropped and why.

## 5. Report

The script's output, your drops, and the verdict. Once the PR exists, post the output on it as one comment folded in `<details><summary>Review: <verdict></summary>` (`gh pr comment --body-file`); `venuta-retro` reads it to spot mistakes that recur across PRs. Fix only in-scope blockers without asking, within the retry cap in [gates.md](../venuta-mode/gates.md). Of the advisories, fix only a regression this PR causes ([venuta-mode](../venuta-mode/SKILL.md#3-gate)); the rest never trigger edits, retries or a merge hold. A blocking fix that changes scope or behaviour the ticket didn't ask for goes to the user first.
