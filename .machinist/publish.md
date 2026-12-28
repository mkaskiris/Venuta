# Venuta pull request

The factory's publish step reads this from `main`, and follows it over its default format.

- **Title:** a Conventional Commit (`AGENTS.md`), such as
  `feat(checkout): buyer accepts the Org's terms (VEN-76)`.
- **Body:** [shipping](../.claude/skills/venuta-mode/playbooks/shipping.md) step 4, then the
  factory's own Review and Assumptions sections, then the ticket link.
- **Screens:** no screenshots or video. When the branch changes what a person sees and `merge-gate.json`
  in the control directory doesn't say `approve`, name under `## Verification` the specs whose
  `shot()` calls show it, so the user can ask a thread for them.
