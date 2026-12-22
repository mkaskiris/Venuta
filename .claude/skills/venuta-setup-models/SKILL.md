---
name: venuta-setup-models
description: Show or change the interactive Venuta coordinator (the thread's own agent), scout, builders and reviewers across providers.
disable-model-invocation: true
argument-hint: "[role model effort]"
---

# Venuta setup models

[Interactive assignments](../venuta-mode/models.json) apply to T3 sessions. The factory has its own agent configuration. The role briefs in `.claude/agents/` describe the work and tool limits.

1. Show the current table with `node .claude/skills/venuta-setup-models/scripts/set-model.mjs --list`.
2. Verify the exact model ID and effort with `orchestrator_capabilities` before saving. The script checks the provider family and [model rules](../venuta-mode/gates.md#model-rules) offline. For each requested change run `node .claude/skills/venuta-setup-models/scripts/set-model.mjs <role> <model-id> <effort>`. Use `--user-asked` only for an explicit request for Fable or xhigh. Relay a refusal and stop.
3. For a coordinator change, compare the new assignment with the default for new threads in `t3_project_read`. Report any mismatch. Only when the user authorizes changing the project default, use `t3_project_update` and verify with `t3_project_read`. Leave the active thread alone unless asked.
4. Confirm with `--list`. Use `--target <role>` to inspect the provider, model and effort for delegation.
