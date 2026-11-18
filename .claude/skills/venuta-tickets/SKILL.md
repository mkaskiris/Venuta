---
name: venuta-tickets
description: Break a Venuta spec, plan or conversation into tracer-bullet tickets with blocking links, sized and routed, published to Linear.
disable-model-invocation: true
argument-hint: "[spec Project name or path]"
---

# Venuta tickets

1. **Gather**: work from the conversation, or fetch the spec Project the user passed (description and comments). If the code area is unfamiliar, `venuta-scout` maps it. Look for a **prefactor** that makes the change easy; it becomes the first ticket.
2. **Slice vertically**: each ticket is a **tracer bullet**: a narrow but complete path through every layer (schema, `core`, oRPC, UI, tests), demoable on its own and sized for one fresh session.
   - **Wide refactors and schema changes** go expand → migrate in batches → contract, each batch its own ticket blocked by the expand.
3. **Propose** the breakdown once, as a numbered list: title, blocked by, what it delivers, size (S/M/L per [gates.md](../venuta-mode/gates.md)), builder (`venuta-builder` or `venuta-builder-lite`). A ticket that touches a gates.md risk area (schema, auth, payments, tenancy) is L and goes to `venuta-builder`, however small it looks. Each acceptance criterion names its test seam (unit, oRPC, route, e2e); walk the ticket's own actions in sequence (do A, then B) and check every criterion still holds. End with ➡️ "publish as is". Iterate until the user accepts.
4. **Publish** per [tracker.md](../venuta-mode/tracker.md), blockers first so links use real ids, labelled `ready-for-agent`, in the spec's Project. Leave the Project description untouched.

Ticket body:

```md
## What to build
The end-to-end behaviour, from the user's perspective.

## Acceptance criteria
- [ ] ...

## Size and builder
M · venuta-builder
```

No file paths or code snippets: they go stale.
