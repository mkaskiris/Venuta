---
name: venuta-wayfinder
description: Plan an effort too big and foggy for one session as a Linear map of decision tickets, resolved one per session until the way is clear.
disable-model-invocation: true
argument-hint: <loose idea, or a map issue to work through>
---

# Venuta wayfinder

A loose idea, too big for one session, wrapped in **fog of war**. Chart the way to the **destination** as a **map** of **decision tickets** in Linear ([tracker.md](../venuta-mode/tracker.md)), then resolve them one at a time. Wayfinding produces decisions, not code: the urge to just build it means you've reached the edge of the map; hand off to `venuta-spec`.

## The map

One Linear issue labelled `wayfinder:map`; its tickets are sub-issues. It's an index: each decision lives in its ticket, and the map links and gists it. Refer to every issue by its **title** (with the link inside), never a bare id.

```md
## Destination
<the spec, decision or change this effort reaches; one or two lines>

## Notes
<standing preferences; skills each session should use>

## Decisions so far
- [<closed ticket title>](link): <one-line answer>

## Not yet specified
<fog: in scope, but not sharp enough to ticket yet>

## Out of scope
- [<closed ticket title>](link): <why>
```

## Tickets

Body: `## Question` and the decision it resolves, sized for one session. Label `wayfinder:<type>`:

- **research** (AFK): facts from docs or APIs. `venuta-scout` resolves it, one at a time.
- **prototype** (HITL): a cheap artifact to react to, via the `mattpocock-skills:prototype` skill.
- **grilling** (HITL, the default): `venuta-grill`, which records via `venuta-domain`.
- **task**: work that must happen before a decision (sign up, provision, move data). AFK if you can do it, else a checklist for the user.

**Ticket or fog?** Ticket when you can state the question sharply now, even if it's blocked. Otherwise it stays in "Not yet specified". Work past the destination is closed and listed under "Out of scope".

## Chart the map (user brings an idea)

1. **Destination**: settle it with `venuta-grill`.
2. **Frontier**: grill breadth-first for the open decisions. No fog? Then there's no map to make: say so and suggest `venuta-mode`.
3. **Create** the map, then the tickets, then wire "blocked by" in a second pass (ids exist only after creation).
4. Stop. Charting is one session.

## Work the map (user brings a map)

1. Load the map, not every ticket. Take the ticket the user named, or the first open, unblocked, unassigned one. **Claim** it by assigning yourself first.
2. Resolve it as its label says. Fetch related tickets on demand.
3. Post the answer as a comment, close the ticket, add a line to "Decisions so far".
4. Create newly visible tickets, graduate fog, close anything now out of scope.

One ticket per session. When no tickets and no fog remain, hand off to `venuta-spec`.
