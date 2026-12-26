import { and, asc, eq, type SQL, sql } from 'drizzle-orm'
import type { Db } from '../index.ts'
import {
  type EventTx,
  isPublic,
  type LockedEvent,
  type RowOf,
  underEvent,
} from './event.repository.ts'
import { event, registrationAnswer, registrationQuestion } from './event.schema.ts'
import { questionFields } from './question.repository.ts'

// No answer or count: anyone reads these on the public page.
const askedFields = {
  id: registrationQuestion.id,
  label: registrationQuestion.label,
  type: registrationQuestion.type,
  required: sql<boolean>`${registrationQuestion.requiredSince} is not null`,
  choices: questionFields.choices,
} as const

export type AskedQuestionRow = RowOf<typeof askedFields>

const inOrder: SQL[] = [asc(registrationQuestion.position), asc(registrationQuestion.id)]

function listShown(db: Db, scope: SQL | undefined): Promise<AskedQuestionRow[]> {
  return db
    .select(askedFields)
    .from(registrationQuestion)
    .innerJoin(
      event,
      and(
        eq(event.id, registrationQuestion.eventId),
        eq(event.organizationId, registrationQuestion.organizationId),
      ),
    )
    .where(scope)
    .orderBy(...inOrder)
}

/** The questions of the Published or Cancelled Event with `shortCode`, in any Org, in order. */
export function listOfPublished(db: Db, shortCode: string): Promise<AskedQuestionRow[]> {
  return listShown(db, and(eq(event.shortCode, shortCode), isPublic))
}

/** The questions of the Org's Draft with `shortCode`, as its public page will ask them. */
export function listOfDraft(db: Db, orgId: string, shortCode: string): Promise<AskedQuestionRow[]> {
  return listShown(
    db,
    and(
      eq(registrationQuestion.organizationId, orgId),
      eq(event.shortCode, shortCode),
      eq(event.status, 'draft'),
    ),
  )
}

export function listAsked(tx: EventTx, of: LockedEvent): Promise<AskedQuestionRow[]> {
  return tx
    .select(askedFields)
    .from(registrationQuestion)
    .where(underEvent(of, registrationQuestion))
    .orderBy(...inOrder)
}

/** Stores the answers of tickets of the locked Event, checked against its questions under the lock. */
export async function insert(
  tx: EventTx,
  of: LockedEvent,
  tickets: {
    registrationId: string
    answers: ({ questionId: string } & ({ text: string } | { choiceIds: string[] }))[]
  }[],
): Promise<void> {
  const rows = tickets.flatMap(({ registrationId, answers }) =>
    answers.flatMap(({ questionId, ...answer }) => {
      const values =
        'text' in answer ? [answer] : answer.choiceIds.map((choiceId) => ({ choiceId }))
      return values.map((value) => ({
        ...value,
        id: crypto.randomUUID(),
        organizationId: of.organizationId,
        eventId: of.id,
        registrationId,
        questionId,
      }))
    }),
  )
  if (!rows.length) return
  try {
    await tx.insert(registrationAnswer).values(rows)
  } catch {
    // The error quotes the values, which can be about health or religion and must not be logged.
    throw new Error(`Answers for Event ${of.id} could not be stored`)
  }
}

/** Moves every answer of one ticket of the locked Event to another. */
export async function move(
  tx: EventTx,
  of: LockedEvent,
  { from, to }: { from: string; to: string },
): Promise<void> {
  await tx
    .update(registrationAnswer)
    .set({ registrationId: to })
    .where(and(underEvent(of, registrationAnswer), eq(registrationAnswer.registrationId, from)))
}
