import type { Db } from '@venuta/db'
import * as profiles from '@venuta/db/identity/profile.repository'
import { type ProfileInput, profileInput } from './profile-input.ts'

export type { ProfileFields as Profile } from '@venuta/db/identity/profile.repository'

/** A Person's Profile. Every Person has one, created at sign-up. */
export async function getProfile(db: Db, personId: string) {
  return mustExist(await profiles.findByPersonId(db, personId), personId)
}

/** Validates `input` (throws a ZodError if invalid) and saves it as the Person's Profile. */
export async function updateProfile(db: Db, personId: string, input: ProfileInput) {
  return mustExist(await profiles.update(db, personId, profileInput.parse(input)), personId)
}

function mustExist<T>(profile: T | undefined, personId: string): T {
  if (!profile) throw new Error(`Person ${personId} has no Profile`)
  return profile
}
