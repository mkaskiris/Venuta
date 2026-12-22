# Venuta pull request

The factory's publish step reads this from `main`, and follows it over its default format.

- **Title:** a Conventional Commit (`AGENTS.md`), such as
  `feat(checkout): buyer accepts the Org's terms (VEN-76)`.
- **Body:** [shipping](../.claude/skills/venuta-mode/playbooks/shipping.md) step 4, then the
  factory's own Review and Assumptions sections, then the ticket link.
- **Evidence:** none when `merge-gate.json` in the control directory says `approve`: the pull request
  merges without anyone looking, and missing stills don't lower Agent confidence. Otherwise, when the branch changes what a person sees, run shipping step 5 for the
  specs that show it, with `--grep` for the tests of the flows that changed, and append its
  `## Evidence` section. Record nothing for a spec whose screens look the same, such as one that
  only moved to a shared helper. If a run fails, say so under
  `## Verification` with the error's last lines; a failed run never blocks the pull request.
