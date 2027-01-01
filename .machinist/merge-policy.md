# Venuta merge policy

The factory's merge gate reads this file from `main`. CI (`pnpm verify` and Playwright) has
already passed before a pull request can merge, and CODEOWNERS makes a person approve the
paths listed there whatever this gate decides. Judge **blast radius and reversibility**: can a
single `git revert` undo this cleanly, with no data, money or access left wrong?

Venuta is pre-release: no users, no production data. Optimise for shipping small, reversible
batches quickly.

Auto-merge (`decision: "approve"`, `risk: "low"`):
- Features, UI, copy, bug fixes, refactors and performance work with tests that prove them
- Repository queries that keep every tenant-owned read and write scoped by `org_id`, by the
  signed-in Person, or to Published data, as before
- Tests, docs, translations and developer scripts
- Anything a single `git revert` undoes

Require human review (`decision: "human_review"`, `risk: "medium"` or `"high"`). An item here wins over the
list above, however small, additive or reversible the change is. In doubt whether one applies, it does:
- **Schema:** migrations, table or column definitions, or anything in `packages/db/drizzle/`
- **Tenancy:** a query that adds, removes or loosens an `org_id` or signed-in-Person condition,
  or a new query on a tenant-owned table without one
- **Auth and roles:** sign-in, sessions, invitations, Member roles, a new or changed permission
  check, an action without one, or more people able to read someone's personal data. A new action
  behind a permission check that already exists, unchanged, is a feature
- **Money:** Stripe, the Payments port, Orders (what one contains, and when one is accepted or
  refused, even with every price unchanged), prices, VAT or refunds, including discounts, any other
  input to what a Buyer pays, and anything sent to Stripe, such as a return address
- **Email to people:** a new email, or a change to who receives one
- **Rules agents work by:** CI, `.agents/`, `AGENTS.md`, `.claude/`, `CLAUDE.md`, `.codex/`,
  `scripts/guardrails/`, `.machinist/`, dependency-cruiser or Biome rules, or a new or major-version dependency
- **Integrity:** skipped, deleted or weakened tests, or changes well outside the request
