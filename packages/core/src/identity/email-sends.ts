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

/** `emailId` tells the email apart from others under its `identifier`. */
type Send = { identifier: string; emailId: string }

export function countSends(db: Pick<Db, 'insert'>, sends: Send[], windowMs: number) {
  const expiresAt = new Date(Date.now() + windowMs)
  return verifications.insert(
    db,
    sends.map(({ identifier, emailId }) => ({ identifier, value: emailId, expiresAt })),
  )
}

export function uncountSend(db: Pick<Db, 'delete'>, { identifier, emailId }: Send) {
  return verifications.remove(db, { identifier, value: emailId })
}
