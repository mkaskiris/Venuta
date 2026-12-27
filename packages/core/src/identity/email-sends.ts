import type { Db } from '@venuta/db'
import * as verifications from '@venuta/db/identity/verification.repository'

/** Each send is a value in Better Auth's verification table that expires once it no longer counts. */
export function countRecentSends(db: Pick<Db, 'select'>, identifiers: string[]) {
  return verifications.countUnexpired(db, identifiers, new Date())
}
