# Coding standards

Judgement calls the Standards reviewer checks. Rules a tool can enforce live in Biome, dependency-cruiser or a test instead.

- **Writes return their row.** A repository write whose caller needs the row returns it with `RETURNING`; the service reads back only to tell why nothing was written (not found or a conflict).
