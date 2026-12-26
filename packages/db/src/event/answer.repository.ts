import { and, asc, eq, isNull, type SQL, sql } from 'drizzle-orm'
import type { Db } from '../index.ts'
import {
  type EventTx,
  isPublic,
  type LockedEvent,
  type RowOf,
  underEvent,
} from './event.repository.ts'
import {
  event,
  order,
  registration,
  registrationAnswer,
  registrationQuestion,
  registrationQuestionChoice,
} from './event.schema.ts'
import { questionFields } from './question.repository.ts'
import { heldBy, joinItsEvent, joinItsOrder } from './registration.repository.ts'

// No answer or count: anyone reads these on the public page.
const askedFields = {
  id: registrationQuestion.id,
  preset: registrationQuestion.preset,
  label: registrationQuestion.label,
  type: registrationQuestion.type,
  required: sql<boolean>`${registrationQuestion.requiredSince} is not null`,
  choices: questionFields.choices,
} as const

export type AskedQuestionRow = RowOf<typeof askedFields>

const inOrder: SQL[] = [asc(registrationQuestion.position), asc(registrationQuestion.id)]

const joinEventOfQuestion: SQL | undefined = and(
  eq(event.id, registrationQuestion.eventId),
  eq(event.organizationId, registrationQuestion.organizationId),
)

function listShown(db: Db, scope: SQL | undefined): Promise<AskedQuestionRow[]> {
  return db
    .select(askedFields)
    .from(registrationQuestion)
    .innerJoin(event, joinEventOfQuestion)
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

type Answer = { questionId: string } & ({ text: string } | { choiceIds: string[] })

const answerFields = {
  registrationId: registrationAnswer.registrationId,
  questionId: registrationAnswer.questionId,
  text: sql<string | null>`min(${registrationAnswer.text})`,
  choiceIds: sql<
    string[]
  >`coalesce(array_agg(${registrationAnswer.choiceId}) filter (where ${registrationAnswer.choiceId} is not null), '{}')`,
} as const

const perQuestion = [registrationAnswer.registrationId, registrationAnswer.questionId] as const

function toAnswer({ questionId, text, choiceIds }: RowOf<typeof answerFields>): Answer {
  return text === null ? { questionId, choiceIds } : { questionId, text }
}

/** What a ticket of the locked Event has answered, in the shape `replace` takes. */
export async function listForEdit(
  tx: EventTx,
  of: LockedEvent,
  registrationId: string,
): Promise<Answer[]> {
  const rows = await tx
    .select(answerFields)
    .from(registrationAnswer)
    .where(ofTicket(of, registrationId))
    .groupBy(...perQuestion)
  return rows.map(toAnswer)
}

/** The answers `personId` may read, by ticket: of the active ones they hold at the Event with `shortCode`. */
export async function listOfPerson(
  db: Db,
  shortCode: string,
  personId: string,
): Promise<Map<string, Answer[]>> {
  const rows = await db
    .select(answerFields)
    .from(registrationAnswer)
    .innerJoin(
      registration,
      and(
        eq(registration.organizationId, registrationAnswer.organizationId),
        eq(registration.eventId, registrationAnswer.eventId),
        eq(registration.id, registrationAnswer.registrationId),
      ),
    )
    .innerJoin(event, joinItsEvent)
    .innerJoin(order, joinItsOrder)
    .where(and(eq(event.shortCode, shortCode), eq(registration.status, 'active'), heldBy(personId)))
    .groupBy(...perQuestion)
  const byTicket = new Map<string, Answer[]>()
  for (const row of rows) {
    const { registrationId } = row
    byTicket.set(registrationId, [...(byTicket.get(registrationId) ?? []), toAnswer(row)])
  }
  return byTicket
}

const closingFields = {
  status: event.status,
  startsAt: event.startsAt,
  endsAt: event.endsAt,
  timeZone: event.timeZone,
  detailsCloseDaysBefore: event.detailsCloseDaysBefore,
} as const

/** What decides when the Event's details close, if its Registration `id` left a question unanswered. */
export async function findUnanswered(
  db: Db,
  ticket: { organizationId: string; eventId: string; id: string },
): Promise<RowOf<typeof closingFields> | undefined> {
  const [unanswered] = await db
    .select(closingFields)
    .from(registrationQuestion)
    .innerJoin(event, joinEventOfQuestion)
    .leftJoin(
      registrationAnswer,
      and(
        eq(registrationAnswer.organizationId, registrationQuestion.organizationId),
        eq(registrationAnswer.questionId, registrationQuestion.id),
        eq(registrationAnswer.registrationId, ticket.id),
      ),
    )
    .where(
      and(
        eq(registrationQuestion.organizationId, ticket.organizationId),
        eq(registrationQuestion.eventId, ticket.eventId),
        isNull(registrationAnswer.id),
      ),
    )
    .limit(1)
  return unanswered
}

const answeredFields = {
  id: registrationQuestion.id,
  label: registrationQuestion.label,
  /** The text, or the label of each choice picked in the question's order; none when unanswered. */
  answers: sql<string[]>`coalesce(
    json_agg(coalesce(${registrationAnswer.text}, ${registrationQuestionChoice.label})
      order by ${registrationQuestionChoice.position}, ${registrationQuestionChoice.id})
      filter (where ${registrationAnswer.id} is not null),
    '[]')`,
} as const

type AnsweredQuestionRow = RowOf<typeof answeredFields>

/**
 * Every question of the Org's Event with `shortCode`, in order, with what its Registration
 * `registrationId`, active or not, answered, or undefined when the Event has no such one.
 */
export async function listOfTicket(
  db: Db,
  orgId: string,
  shortCode: string,
  registrationId: string,
): Promise<AnsweredQuestionRow[] | undefined> {
  const [ticket] = await db
    .select({ eventId: registration.eventId })
    .from(registration)
    .innerJoin(event, joinItsEvent)
    .where(
      and(
        eq(registration.organizationId, orgId),
        eq(event.shortCode, shortCode),
        eq(registration.id, registrationId),
      ),
    )
  if (!ticket) return undefined
  return db
    .select(answeredFields)
    .from(registrationQuestion)
    .leftJoin(
      registrationAnswer,
      and(
        eq(registrationAnswer.organizationId, registrationQuestion.organizationId),
        eq(registrationAnswer.questionId, registrationQuestion.id),
        eq(registrationAnswer.registrationId, registrationId),
      ),
    )
    .leftJoin(
      registrationQuestionChoice,
      and(
        eq(registrationQuestionChoice.organizationId, registrationAnswer.organizationId),
        eq(registrationQuestionChoice.id, registrationAnswer.choiceId),
      ),
    )
    .where(
      and(
        eq(registrationQuestion.organizationId, orgId),
        eq(registrationQuestion.eventId, ticket.eventId),
      ),
    )
    .groupBy(registrationQuestion.id)
    .orderBy(...inOrder)
}

/** Stores the answers of tickets of the locked Event, checked against its questions under the lock. */
export async function insert(
  tx: EventTx,
  of: LockedEvent,
  tickets: {
    registrationId: string
    answers: Answer[]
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

const ofTicket = (of: LockedEvent, registrationId: string): SQL | undefined =>
  and(underEvent(of, registrationAnswer), eq(registrationAnswer.registrationId, registrationId))

/** Stores `answers`, checked as for `insert`, in place of all the ticket of the locked Event had. */
export async function replace(
  tx: EventTx,
  of: LockedEvent,
  ticket: { registrationId: string; answers: Answer[] },
): Promise<void> {
  await tx.delete(registrationAnswer).where(ofTicket(of, ticket.registrationId))
  await insert(tx, of, [ticket])
}

/** Moves every answer of one ticket of the locked Event to another. */
export async function move(
  tx: EventTx,
  of: LockedEvent,
  { from, to }: { from: string; to: string },
): Promise<void> {
  await tx.update(registrationAnswer).set({ registrationId: to }).where(ofTicket(of, from))
}
