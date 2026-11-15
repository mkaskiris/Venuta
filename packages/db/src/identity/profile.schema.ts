import { pgTable, text } from 'drizzle-orm/pg-core'
import { timestamps } from '../columns.ts'
import { person } from './auth.schema.ts'

/** What others see of a Person when networking. Created for every new Person at sign-up. */
export const profile = pgTable('profile', {
  personId: text('person_id')
    .primaryKey()
    .references(() => person.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  headline: text('headline'),
  company: text('company'),
  avatarUrl: text('avatar_url'),
  ...timestamps,
})
