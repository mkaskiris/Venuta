---
name: venuta-grill
description: Interview the user, one question at a time with a suggested answer, to sharpen a Venuta plan or idea, recording terms and decisions as they settle.
disable-model-invocation: true
argument-hint: <plan, idea or decision>
---

# Venuta grill

Reach a shared understanding of a plan with as few questions as possible.

1. **Map the design tree**: every decision and the decisions hanging off it. Keep it to yourself.
2. **Settle facts yourself**: anything the code, docs or tools can answer goes to `venuta-scout`, never to the user.
3. **Ask only what changes the outcome**, one question per message, from the **frontier** (decisions whose prerequisites are settled). Format:

   ```
   ❓ <question, with options if useful>
   ➡️ <your suggested answer>
   ```

   Word it so "yes" accepts your suggestion. Keep the question to a few lines; expand only if asked.
4. **Assume the small stuff**: decisions with an obvious default don't get a question. Track them as assumptions.
5. **Record as you go**: when a term or a hard-to-reverse decision settles, follow the `venuta-domain` skill.
6. **Done** when the frontier is empty. Close with the decisions made and the assumptions list in one block, and ask for one confirmation with ➡️ "accept all".

Act on the result only after that confirmation.
