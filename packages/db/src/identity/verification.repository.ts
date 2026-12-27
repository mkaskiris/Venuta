import { and, count, gt, inArray } from 'drizzle-orm'
import type { Db } from '../index.ts'
import { verification } from './auth.schema.ts'

export async function countUnexpired(
  db: Pick<Db, 'select'>,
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
