import { eq, inArray } from 'drizzle-orm'
import type { Db } from '../index.ts'
import { person } from './auth.schema.ts'
import { profile } from './profile.schema.ts'

const fields: Pick<typeof profile, 'name' | 'headline' | 'company' | 'avatarUrl'> = {
  name: profile.name,
  headline: profile.headline,
  company: profile.company,
  avatarUrl: profile.avatarUrl,
}

/** The fields of a Profile others see. */
export type ProfileFields = Pick<
  typeof profile.$inferSelect,
  'name' | 'headline' | 'company' | 'avatarUrl'
>

export async function findByPersonId(db: Db, personId: string): Promise<ProfileFields | undefined> {
  const [row] = await db.select(fields).from(profile).where(eq(profile.personId, personId))
  return row
}

/** Inserts the Person's Profile, or does nothing if they already have one. */
export async function insertIfMissing(
  db: Db,
  personId: string,
  values: Pick<ProfileFields, 'name' | 'avatarUrl'>,
): Promise<void> {
  await db
    .insert(profile)
    .values({ personId, ...values })
    .onConflictDoNothing({ target: profile.personId })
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

/** A Person's sign-up name and email, with their Profile name, null when they have no Profile. */
export type PersonWithProfileName = Pick<typeof person.$inferSelect, 'name' | 'email'> & {
  personId: string
  profileName: string | null
}

export async function listWithProfileName(
  db: Db,
  personIds: string[],
): Promise<PersonWithProfileName[]> {
  if (personIds.length === 0) return []
  return db
    .select({
      personId: person.id,
      name: person.name,
      email: person.email,
      profileName: profile.name,
    })
    .from(person)
    .leftJoin(profile, eq(profile.personId, person.id))
    .where(inArray(person.id, personIds))
}
