// The identity module's public API (Person, Profile). Other modules and apps
// import identity only through this file.
export { getProfile, type Profile, updateProfile } from './profile.ts'
export { newPerson, type ProfileInput, profileInput, profileLimits } from './profile-input.ts'
