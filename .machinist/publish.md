# Venuta pull request

The factory's publish step reads this from `main`, and follows it over its default format.

- **Title:** a Conventional Commit (`AGENTS.md`), such as
  `feat(checkout): buyer accepts the Org's terms (VEN-76)`.
- **Body:** [shipping](../.claude/skills/venuta-mode/playbooks/shipping.md) step 4, then the
  factory's own Review and Assumptions sections, then the ticket link.
- **Evidence:** when the branch changes a spec in `apps/web/e2e`, run shipping step 5 for each
  changed spec and append its `## Evidence` section. If a run fails, say so under
  `## Verification` with the error's last lines; a failed run never blocks the pull request.
