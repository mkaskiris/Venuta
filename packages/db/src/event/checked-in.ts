import { type Column, type SQL, sql } from 'drizzle-orm'
import { qualified } from '../columns.ts'
import { registration, sessionPlace } from './event.schema.ts'

/** Whether the Registration was checked in at the entrance, which is what attendance counts. */
export const checkedIn: SQL<boolean> = sql<boolean>`${registration.checkedInAt} is not null`

const ticket = (column: Column): SQL => qualified(registration, column)
const place = (column: Column): SQL => qualified(sessionPlace, column)

/** Whether it was checked in at the entrance or at a Session, which locks the ticket. */
export const checkedInAnywhere: SQL<boolean> = sql<boolean>`(${ticket(registration.checkedInAt)} is not null
  or exists (select 1 from ${sessionPlace}
    where ${place(sessionPlace.organizationId)} = ${ticket(registration.organizationId)}
      and ${place(sessionPlace.eventId)} = ${ticket(registration.eventId)}
      and ${place(sessionPlace.registrationId)} = ${ticket(registration.id)}
      and ${place(sessionPlace.checkedInAt)} is not null))`
