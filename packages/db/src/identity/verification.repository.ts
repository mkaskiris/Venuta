import { and, count, eq, gt, inArray, sql } from 'drizzle-orm'
import type { Db } from '../index.ts'
import { verification } from './auth.schema.ts'

type Queries = Pick<Db, 'select' | 'insert' | 'delete' | 'execute'>

export async function lockIdentifiers(
  tx: Pick<Queries, 'execute'>,
  identifiers: string[],
): Promise<void> {
  // In one order for everyone, so two transactions can't each wait for the other.
  await tx.execute(sql`
    select pg_advisory_xact_lock(hashtextextended(identifier, 0))
    from (select unnest(${sql.param(identifiers)}::text[]) as identifier order by 1) sorted
  `)
}

export async function countUnexpired(
  db: Pick<Queries, 'select'>,
  identifiers: string[],
  now: Date,
): Promise<Map<string, number>> {
  const rows = await db
    .select({ identifier: verification.identifier, values: count() })
    .from(verification)
    .where(and(inArray(verification.identifier, identifiers), gt(verification.expiresAt, now)))
    .groupBy(verification.identifier)
  return new Map(rows.map(({ identifier, values }) => [identifier, values]))
}

export async function insert(
  db: Pick<Queries, 'insert'>,
  values: Pick<typeof verification.$inferInsert, 'identifier' | 'value' | 'expiresAt'>[],
): Promise<void> {
  await db
    .insert(verification)
    .values(values.map((value) => ({ ...value, id: crypto.randomUUID() })))
}

export async function remove(
  db: Pick<Queries, 'delete'>,
  { identifier, value }: Pick<typeof verification.$inferSelect, 'identifier' | 'value'>,
): Promise<void> {
  await db
    .delete(verification)
    .where(and(eq(verification.identifier, identifier), eq(verification.value, value)))
}
