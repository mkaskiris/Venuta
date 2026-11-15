---
name: venuta-setup-models
description: Show or change the model and effort each Venuta subagent runs on, enforcing the model rules.
disable-model-invocation: true
argument-hint: "[agent model effort]"
---

# Venuta setup models

The agents' frontmatter in `.claude/agents/venuta-*.md` is the single source of truth. The script reads and rewrites it and enforces the model rules in [gates.md](../venuta-mode/gates.md); don't edit the frontmatter by hand.

1. **Show** the current table: `node .claude/skills/venuta-setup-models/scripts/set-model.mjs --list`.
2. **Change**: for each change the user asks for, run `node .claude/skills/venuta-setup-models/scripts/set-model.mjs <agent> <model> <effort>`. Models: `haiku`, `sonnet`, `opus`, `fable`. Efforts: `low`, `medium`, `high`, `xhigh`.
   - Add `--user-asked` only when the user explicitly named `xhigh` or `fable` in this conversation.
   - If the script refuses, relay its reason; don't work around it.
3. **Confirm** with `--list` and report the table.
