import { and, asc, type Column, eq, type SQL, sql } from 'drizzle-orm'
import { qualified } from '../columns.ts'
import type { Db } from '../index.ts'
import { type EventTx, type LockedEvent, type RowOf, underEvent } from './event.repository.ts'
import {
  event,
  registrationAnswer,
  registrationQuestion,
  registrationQuestionChoice,
} from './event.schema.ts'

/** What an owner or admin sets on a question, as stored. */
export type QuestionValues = Pick<
  typeof registrationQuestion.$inferInsert,
  'label' | 'type' | 'preset' | 'requiredSince'
>

const questionColumn = (column: Column): SQL => qualified(registrationQuestion, column)
const choiceColumn = (column: Column): SQL => qualified(registrationQuestionChoice, column)
const answerColumn = (column: Column): SQL => qualified(registrationAnswer, column)

export const questionFields = {
  id: registrationQuestion.id,
  label: registrationQuestion.label,
  type: registrationQuestion.type,
  preset: registrationQuestion.preset,
  requiredSince: registrationQuestion.requiredSince,
  version: registrationQuestion.version,
  /** In the order they show; none for a short text. */
  choices: sql<{ id: string; label: string }[]>`(select coalesce(
      json_agg(json_build_object('id', ${choiceColumn(registrationQuestionChoice.id)},
        'label', ${choiceColumn(registrationQuestionChoice.label)})
        order by ${choiceColumn(registrationQuestionChoice.position)}, ${choiceColumn(registrationQuestionChoice.id)}),
      '[]')
    from ${registrationQuestionChoice}
    where ${choiceColumn(registrationQuestionChoice.questionId)} = ${questionColumn(registrationQuestion.id)}
      and ${choiceColumn(registrationQuestionChoice.eventId)} = ${questionColumn(registrationQuestion.eventId)}
      and ${choiceColumn(registrationQuestionChoice.organizationId)} = ${questionColumn(registrationQuestion.organizationId)})`,
  /** Its tickets with an answer, cancelled ones too: removing the question deletes theirs as well. */
  answeredCount: sql<number>`(select count(distinct ${answerColumn(registrationAnswer.registrationId)})::int
    from ${registrationAnswer}
    where ${answerColumn(registrationAnswer.questionId)} = ${questionColumn(registrationQuestion.id)}
      and ${answerColumn(registrationAnswer.organizationId)} = ${questionColumn(registrationQuestion.organizationId)})`,
} as const

/** A question as its Event's workspace shows it. */
export type QuestionRow = RowOf<typeof questionFields>

/** The Org's Event with `shortCode`'s questions in order, or undefined when it has no such Event. */
export async function listOfEvent(
  db: Db,
  orgId: string,
  shortCode: string,
): Promise<QuestionRow[] | undefined> {
  const [found] = await db
    .select({ id: event.id })
    .from(event)
    .where(and(eq(event.organizationId, orgId), eq(event.shortCode, shortCode)))
  if (!found) return undefined
  return db
    .select(questionFields)
    .from(registrationQuestion)
    .where(
      and(
        eq(registrationQuestion.organizationId, orgId),
        eq(registrationQuestion.eventId, found.id),
      ),
    )
    .orderBy(asc(registrationQuestion.position), asc(registrationQuestion.id))
}

/** The place and preset of each of the Event's questions, in no order. */
export function listPlaces(
  tx: EventTx,
  of: LockedEvent,
): Promise<Pick<typeof registrationQuestion.$inferSelect, 'position' | 'preset'>[]> {
  return tx
    .select({ position: registrationQuestion.position, preset: registrationQuestion.preset })
    .from(registrationQuestion)
    .where(underEvent(of, registrationQuestion))
}

const theQuestion = (of: LockedEvent, id: string): SQL | undefined =>
  and(underEvent(of, registrationQuestion), eq(registrationQuestion.id, id))

export async function findVersion(
  tx: EventTx,
  of: LockedEvent,
  id: string,
): Promise<number | undefined> {
  const [found] = await tx
    .select({ version: registrationQuestion.version })
    .from(registrationQuestion)
    .where(theQuestion(of, id))
  return found?.version
}

/** Adds the question with `choices`, in that order. */
export async function insert(
  tx: EventTx,
  of: LockedEvent,
  values: QuestionValues & { id: string; position: number },
  choices: { id: string; label: string }[],
): Promise<QuestionRow> {
  const parent = { organizationId: of.organizationId, eventId: of.id }
  await tx.insert(registrationQuestion).values({ ...values, ...parent })
  if (choices.length) {
    await tx.insert(registrationQuestionChoice).values(
      choices.map((choice, position) => ({
        ...choice,
        ...parent,
        questionId: values.id,
        position,
      })),
    )
  }
  const [inserted] = await tx
    .select(questionFields)
    .from(registrationQuestion)
    .where(theQuestion(of, values.id))
  if (!inserted) throw new Error(`Question ${values.id} was not inserted`)
  return inserted
}

/** Deletes the question at `version` with its choices and answers. */
export async function remove(
  tx: EventTx,
  of: LockedEvent,
  id: string,
  version: number,
): Promise<void> {
  await tx
    .delete(registrationQuestion)
    .where(and(theQuestion(of, id), eq(registrationQuestion.version, version)))
}
