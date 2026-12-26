import { and, asc, type Column, eq, notInArray, type SQL, sql } from 'drizzle-orm'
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

export const joinEventOfQuestion: SQL | undefined = and(
  eq(event.id, registrationQuestion.eventId),
  eq(event.organizationId, registrationQuestion.organizationId),
)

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

/** The question `id` of the Org's Event with `shortCode`, or undefined when that Event has no such one. */
export async function findOfEvent(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
): Promise<{ id: string; label: string } | undefined> {
  const [found] = await db
    .select({ id: registrationQuestion.id, label: registrationQuestion.label })
    .from(registrationQuestion)
    .innerJoin(event, joinEventOfQuestion)
    .where(
      and(
        eq(registrationQuestion.organizationId, orgId),
        eq(event.shortCode, shortCode),
        eq(registrationQuestion.id, id),
      ),
    )
  return found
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

export async function find(
  tx: EventTx,
  of: LockedEvent,
  id: string,
): Promise<QuestionRow | undefined> {
  const [found] = await tx
    .select(questionFields)
    .from(registrationQuestion)
    .where(theQuestion(of, id))
  return found
}

/** The ids of the Event's questions. */
export async function idsOnEvent(tx: EventTx, of: LockedEvent): Promise<Set<string>> {
  const rows = await tx
    .select({ id: registrationQuestion.id })
    .from(registrationQuestion)
    .where(underEvent(of, registrationQuestion))
  return new Set(rows.map(({ id }) => id))
}

/** The ids of the question's choices that a ticket picked, cancelled ones too. */
export async function pickedChoiceIds(
  tx: EventTx,
  of: LockedEvent,
  questionId: string,
): Promise<Set<string | null>> {
  const rows = await tx
    .selectDistinct({ id: registrationAnswer.choiceId })
    .from(registrationAnswer)
    .where(and(underEvent(of, registrationAnswer), eq(registrationAnswer.questionId, questionId)))
  return new Set(rows.map(({ id }) => id))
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
  const inserted = await find(tx, of, values.id)
  if (!inserted) throw new Error(`Question ${values.id} was not inserted`)
  return inserted
}

/**
 * Changes the question at `version`. `choices`, in that order, become its only ones: one it has
 * already keeps its id and answers, and one left out must have no answer.
 */
export async function update(
  tx: EventTx,
  of: LockedEvent,
  id: string,
  version: number,
  values: Omit<QuestionValues, 'preset'>,
  choices: { id: string; label: string }[],
): Promise<QuestionRow | undefined> {
  const [updated] = await tx
    .update(registrationQuestion)
    .set({ ...values, version: sql`${registrationQuestion.version} + 1` })
    .where(and(theQuestion(of, id), eq(registrationQuestion.version, version)))
    .returning({ id: registrationQuestion.id })
  if (!updated) return undefined
  const itsChoices = and(
    underEvent(of, registrationQuestionChoice),
    eq(registrationQuestionChoice.questionId, id),
  )
  await tx.delete(registrationQuestionChoice).where(
    and(
      itsChoices,
      notInArray(
        registrationQuestionChoice.id,
        choices.map((choice) => choice.id),
      ),
    ),
  )
  if (choices.length) {
    await tx
      .insert(registrationQuestionChoice)
      .values(
        choices.map((choice, position) => ({
          ...choice,
          organizationId: of.organizationId,
          eventId: of.id,
          questionId: id,
          position,
        })),
      )
      .onConflictDoUpdate({
        target: registrationQuestionChoice.id,
        set: {
          label: sql`excluded.label`,
          position: sql`excluded.position`,
          updatedAt: new Date(),
        },
        setWhere: sql`${itsChoices}`,
      })
  }
  return find(tx, of, id)
}

/** Puts the Event's questions in the order of `ids`, which must hold each of them once. */
export async function reorder(tx: EventTx, of: LockedEvent, ids: string[]): Promise<void> {
  await tx
    .update(registrationQuestion)
    .set({
      position: sql`array_position(${sql.param(ids)}::text[], ${registrationQuestion.id}) - 1`,
    })
    .where(underEvent(of, registrationQuestion))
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
