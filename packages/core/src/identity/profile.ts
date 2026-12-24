import { type Db, ok, type Result } from '@venuta/db'
import * as profiles from '@venuta/db/identity/profile.repository'
import type { ImageRefusal } from '../images/image-check.ts'
import type { ImageStore } from '../images/image-store.ts'
import { discardImage, storeImage } from '../images/stored-image.ts'
import { type ProfileInput, profileInput, startingProfile } from './profile-input.ts'

export type Profile = profiles.ProfileFields

/** The Person a Profile starts from: Better Auth's user, as the session returns it. */
type Person = Parameters<typeof startingProfile>[0] & { id: string }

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

/** Validates `input` (throws a ZodError if invalid) and saves the fields it has to the Person's Profile. */
export async function updateProfile(db: Db, personId: string, input: ProfileInput) {
  const changes = profileInput.parse(input)
  // Drizzle refuses an update that sets nothing.
  const saved = Object.keys(changes).length
    ? await profiles.update(db, personId, changes)
    : await profiles.findByPersonId(db, personId)
  return mustExist(saved, personId)
}

/** Stores `file` as the Person's Profile photo, or removes the photo when null (docs/adr/0009). */
export async function setProfilePhoto(
  db: Db,
  store: ImageStore,
  personId: string,
  file: Blob | null,
): Promise<Result<Profile, ImageRefusal>> {
  const stored = file ? await storeImage(store, `profiles/${personId}/photo`, file) : ok(null)
  if (!stored.ok) return stored
  const saved = await profiles.replacePhotoKey(db, personId, stored.value)
  if (!saved && stored.value) await discardImage(store, stored.value)
  const { profile, replacedKey } = mustExist(saved, personId)
  if (replacedKey) await discardImage(store, replacedKey)
  return ok(profile)
}

/**
 * How each of the Persons is shown to others: their Profile name and sign-in
 * email, keyed by Person id. A Person without a Profile shows the name it
 * would start with, without creating it.
 */
export async function findPersonsAsShown(db: Db, personIds: string[]) {
  const rows = await profiles.listWithProfileName(db, personIds)
  return new Map(
    rows.map((row) => [
      row.personId,
      { name: row.profileName ?? startingProfile(row).name, email: row.email },
    ]),
  )
}

function mustExist<T>(profile: T | undefined, personId: string): T {
  if (!profile) throw new Error(`Person ${personId} has no Profile`)
  return profile
}
