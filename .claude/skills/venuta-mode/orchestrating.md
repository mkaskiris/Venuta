# Orchestrating

For work the user asked you to orchestrate, or that splits into independent parts running at the same time. You make the judgement calls and own every subagent's output: read its diff before you report it. Briefs carry the decision, not the debate.

| Work | Who |
|---|---|
| Wide search, long logs, diffs or test output, summaries | `venuta-scout` |
| Mechanical edit, rename, docs, bug fix with known cause, small ticket with a clear spec | `venuta-builder-lite` |
| Every other code change: tickets, migrations, performance, auth, payments, `org_id` | `venuta-builder` |
| Talking with the user, design, specs, debugging hypotheses | you |

- **Parallel builders** each get their own worktree and branch, and parts that touch different files. Parts that depend on each other run one after another.
- **Brief by pointer**: ticket id, spec, files, commit. State the done criterion ("acceptance criteria met, `pnpm verify` green") and what the report must contain. A builder's reported `pnpm verify` output is proof for its `HEAD`; rerun it only after you change code yourself.
- **Long runs**: before a dispatch likely to take over ten minutes, tell the user in one line what is running and roughly how long it takes.
- **Retries**: on a builder's second attempt at a failing gate, promote `venuta-builder-lite` to `venuta-builder`, or raise low or medium effort to high. Give a fresh agent the failed check, the first fix and the evidence it missed. A subagent that reports a blocker or a design question ends the attempt: ask the user. A run lost to an API or infrastructure error isn't an attempt: redispatch it.

## Dispatch

Reviews, the merge gate and scouts use this too.

- **Model and effort** come from [interactive assignments](models.json). Respect the active thread's model and flag a mismatch with the `coordinator` default.
- **Native dispatch** must explicitly pass both model and effort. Use a native alias such as `opus` only when it resolves to the assigned version. If the native tool cannot select the exact assignment, use T3.
- **T3 dispatch** covers cross-provider work. Check `orchestrator_capabilities` and pass the JSON from `node .claude/skills/venuta-setup-models/scripts/set-model.mjs --target <role>` as the `delegate_task` target. Include the role brief path and [tool limits](gates.md#model-rules) in the task. When the assigned Codex model is out of usage, use Opus 5.6 at high effort instead: start a run it cut off again from the beginning, and name the model that ran in the PR. For any other gap, report it and ask before switching.
