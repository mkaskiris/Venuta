import { eq } from 'drizzle-orm'
import type { Db } from '../index.ts'
import { profile } from './profile.schema.ts'

const fields = {
  name: profile.name,
  headline: profile.headline,
  company: profile.company,
  avatarUrl: profile.avatarUrl,
}

/** The fields of a Profile others see. */
export interface ProfileFields {
  name: string
  headline: string | null
  company: string | null
  avatarUrl: string | null
}

export async function findByPersonId(db: Db, personId: string): Promise<ProfileFields | undefined> {
  const [row] = await db.select(fields).from(profile).where(eq(profile.personId, personId))
  return row
}

/** Returns the saved Profile, or undefined if the Person has none. */
export async function update(
  db: Db,
  personId: string,
  changes: ProfileFields,
): Promise<ProfileFields | undefined> {
  const [row] = await db
    .update(profile)
    .set(changes)
    .where(eq(profile.personId, personId))
    .returning(fields)
  return row
}
