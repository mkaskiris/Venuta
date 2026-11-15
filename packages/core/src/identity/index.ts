// The identity module's public API (Person, Profile). Other modules and apps
// import identity only through this file.
export { getProfile, type Profile, updateProfile } from './profile.ts'
export { type ProfileInput, profileInput, profileLimits, startingProfile } from './profile-input.ts'
