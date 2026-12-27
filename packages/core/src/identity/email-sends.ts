import type { Db } from '@venuta/db'
import * as verifications from '@venuta/db/identity/verification.repository'

// A counted email is a value in Better Auth's verification table that expires once it no longer
// counts, as in auth.server.ts (docs/adr/0001-layering.md).

export function lockSends(tx: Pick<Db, 'execute'>, identifiers: string[]) {
  return verifications.lockIdentifiers(tx, identifiers)
}

export function recentSends(db: Pick<Db, 'select'>, identifiers: string[]) {
  return verifications.countUnexpired(db, identifiers, new Date())
}

export function countSends(db: Pick<Db, 'insert'>, identifiers: string[], windowMs: number) {
  const expiresAt = new Date(Date.now() + windowMs)
  return verifications.insert(
    db,
    identifiers.map((identifier) => ({ identifier, value: 'sent', expiresAt })),
  )
}

export function uncountSend(db: Pick<Db, 'select' | 'delete'>, identifier: string) {
  return verifications.deleteLatest(db, identifier)
}
