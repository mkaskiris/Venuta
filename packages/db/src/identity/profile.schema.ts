import { pgTable, text } from 'drizzle-orm/pg-core'
import { timestamps } from '../columns.ts'
import { person } from './auth.schema.ts'

/**
 * A Person's professional details (headline, company), shown when networking.
 * Their name and photo live on `person`. Created for every new Person at sign-up.
 */
export const profile = pgTable('profile', {
  personId: text('person_id')
    .primaryKey()
    .references(() => person.id, { onDelete: 'cascade' }),
  /** @deprecated Unused since VEN-12 (the name lives on `person`); drop in a later release. */
  name: text('name'),
  headline: text('headline'),
  company: text('company'),
  /** @deprecated Unused since VEN-12 (the photo is `person.image`); drop in a later release. */
  avatarUrl: text('avatar_url'),
  ...timestamps,
})
