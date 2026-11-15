import { eq } from 'drizzle-orm'
import type { Db } from '../index.ts'
import { person } from './auth.schema.ts'
import { profile } from './profile.schema.ts'

// A Person has one name and one photo, kept on `person` (Better Auth's user),
// so the session and every screen show the same ones. The Profile adds the
// professional details. Both tables belong to the identity module.
const fields = {
  name: person.name,
  headline: profile.headline,
  company: profile.company,
  avatarUrl: person.image,
}

/** The fields of a Profile others see. */
export interface ProfileFields {
  name: string
  headline: string | null
  company: string | null
  avatarUrl: string | null
}

export async function findByPersonId(db: Db, personId: string): Promise<ProfileFields | undefined> {
  const [row] = await db
    .select(fields)
    .from(profile)
    .innerJoin(person, eq(person.id, profile.personId))
    .where(eq(profile.personId, personId))
  return row
}

/** Returns the saved Profile, or undefined if the Person has none. */
export async function update(
  db: Db,
  personId: string,
  { name, headline, company, avatarUrl }: ProfileFields,
): Promise<ProfileFields | undefined> {
  return db.transaction(async (tx) => {
    const [details] = await tx
      .update(profile)
      .set({ headline, company })
      .where(eq(profile.personId, personId))
      .returning({ headline: profile.headline, company: profile.company })
    if (!details) return undefined
    const [identity] = await tx
      .update(person)
      .set({ name, image: avatarUrl })
      .where(eq(person.id, personId))
      .returning({ name: person.name, avatarUrl: person.image })
    if (!identity) return undefined
    return { name: identity.name, ...details, avatarUrl: identity.avatarUrl }
  })
}
