// The identity module's public API (Person, Profile). Other modules and apps
// import identity only through this file.
export { countSends, lockSends, recentSends, sendWithinLimit, uncountSend } from './email-sends.ts'
export {
  createProfile,
  findPersonsAsShown,
  getOrCreateProfile,
  type Profile,
  setProfilePhoto,
  updateProfile,
} from './profile.ts'
export { type ProfileInput, profileInput, profileLimits, startingProfile } from './profile-input.ts'
