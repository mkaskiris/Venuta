import type { Db } from '@venuta/db'
import * as verifications from '@venuta/db/identity/verification.repository'

// A counted email is a value in Better Auth's verification table that expires once it no longer
// counts, as in auth.server.ts (docs/adr/0001-layering.md).

/** In a transaction, others asking about one of `identifiers` wait until it ends. */
export async function lockRecentSends(db: Pick<Db, 'select' | 'execute'>, identifiers: string[]) {
  await verifications.lockIdentifiers(db, identifiers)
  return verifications.countUnexpired(db, identifiers, new Date())
}

export function countSends(
  db: Pick<Db, 'insert'>,
  sends: { identifier: string; value: string; expiresAt: Date }[],
) {
  return verifications.insert(db, sends)
}

export function uncountSend(db: Pick<Db, 'select' | 'delete'>, identifier: string) {
  return verifications.deleteLatest(db, identifier)
}
