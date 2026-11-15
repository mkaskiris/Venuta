import type { Db } from '@venuta/db'
import * as profiles from '@venuta/db/identity/profile.repository'
import { type ProfileInput, profileInput, startingProfile } from './profile-input.ts'

export type { ProfileFields as Profile } from '@venuta/db/identity/profile.repository'

/** The Person a Profile starts from: Better Auth's user, as the session returns it. */
type Person = { id: string; name: string; email: string; image?: string | null }

/**
 * Creates the Person's Profile from what they signed up with (`startingProfile`).
 * Does nothing if they already have one. Sign-up calls it once the Person is saved.
 */
export async function createProfile(db: Db, person: Person) {
  await profiles.insertIfMissing(db, person.id, startingProfile(person))
}

/**
 * A Person's Profile. Creates it first when it is missing, which happens only
 * if sign-up saved the Person but failed to create their Profile.
 */
export async function getOrCreateProfile(db: Db, person: Person) {
  const profile = await profiles.findByPersonId(db, person.id)
  if (profile) return profile
  await createProfile(db, person)
  // Read back the stored row: a concurrent call may have created it first.
  return mustExist(await profiles.findByPersonId(db, person.id), person.id)
}

/** Validates `input` (throws a ZodError if invalid) and saves it as the Person's Profile. */
export async function updateProfile(db: Db, personId: string, input: ProfileInput) {
  return mustExist(await profiles.update(db, personId, profileInput.parse(input)), personId)
}

function mustExist<T>(profile: T | undefined, personId: string): T {
  if (!profile) throw new Error(`Person ${personId} has no Profile`)
  return profile
}
