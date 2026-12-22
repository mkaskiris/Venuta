# 8. Low-risk PRs merge without a human

Status: accepted 2026-12-02

Agent-built PRs merge on their own when CI passes and the factory's merge gate judges them low risk; a person approves the rest. Before this, the developer merged every PR, which made them the bottleneck on work no one needed to read.

The factory is **Machinist**, run in Docker outside this repo. A Linear ticket or a T3 thread starts a job; the job builds the ticket in a fresh clone, opens a PR as the factory's own GitHub App, and its merge gate judges the diff against [`.machinist/merge-policy.md`](../../.machinist/merge-policy.md), read from `main` so a PR can't loosen its own gate. Machinist's tripwire forces human review on workflow files, migrations and newly skipped tests whatever the gate says.

Interactive threads use the same gate and policy: the agent that built the PR merges it once an independent review, the gate and CI pass ([gates.md](../../.claude/skills/venuta-mode/gates.md#merge-gate)).

Two layers decide, so neither has to be perfect:

- **CODEOWNERS** (GitHub, deterministic): schema, auth, payments, dependencies and the rules agents work by need the owner's approval.
- **The merge gate** (an agent): judgements no path can make, such as a repository query that drops its `org_id` condition, or an email to new recipients.

## Consequences

- The App has no Workflows permission, so a job can't change CI; `.github/` changes come from the developer.
- Enforcing CODEOWNERS and required checks needs branch protection, which GitHub Free offers only on public repositories. Going private again needs GitHub Pro, or the merge gate alone decides.
- Repositories are not in CODEOWNERS: nearly every ticket touches one, and the tenancy rule is what matters, which the gate judges.
- The factory starts in observe mode (comments its verdict, merges nothing) until its verdicts match the developer's on a handful of PRs.
