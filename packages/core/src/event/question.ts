import { type Db, fail, ok, type Result } from '@venuta/db'
import * as answers from '@venuta/db/event/answer.repository'
import * as events from '@venuta/db/event/event.repository'
import * as questions from '@venuta/db/event/question.repository'
import { closedToEdits, type EventClosed } from './event.ts'
import { namesEachOnce } from './names-each-once.ts'
import {
  presetQuestions,
  type QuestionEdit,
  type QuestionInput,
  type QuestionPreset,
  questionLimits,
} from './question-input.ts'

export type Question = questions.QuestionRow

/**
 * The questions the Org's Event with `shortCode` asks, in order, or undefined when the
 * Org has no such Event. Callers check the reader may.
 */
export function listQuestions(db: Db, orgId: string, shortCode: string) {
  return questions.listOfEvent(db, orgId, shortCode)
}

/**
 * How many tickets of the Org's Event with `shortCode` are active and, for each of its questions in
 * order, how many of those answered it and picked each choice, most picked first; undefined when the
 * Org has no such Event. Callers check the reader may.
 */
export async function countAnswers(db: Db, orgId: string, shortCode: string) {
  const [asked, counts] = await Promise.all([
    questions.listOfEvent(db, orgId, shortCode),
    answers.countActive(db, orgId, shortCode),
  ])
  if (!asked) return undefined
  const countOf = (questionId: string, choiceId: string | null) =>
    counts.find((row) => row.questionId === questionId && row.choiceId === choiceId)?.count ?? 0
  return {
    active: counts.find(({ total }) => total)?.count ?? 0,
    questions: asked.map(({ id, choices }) => ({
      id,
      answered: countOf(id, null),
      choices: choices
        .map((choice) => ({ ...choice, count: countOf(id, choice.id) }))
        .sort((a, b) => b.count - a.count),
    })),
  }
}

export type AnswerCounts = NonNullable<Awaited<ReturnType<typeof countAnswers>>>

/**
 * Adds a question of the organizer's own after the others on the Org's Event with
 * `shortCode`, or returns undefined when the Org has none. Callers check the Member may.
 */
export function addQuestion(
  db: Db,
  orgId: string,
  shortCode: string,
  input: QuestionInput,
): Promise<Result<Question, 'QUESTION_LIMIT' | EventClosed> | undefined> {
  const now = new Date()
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    const existing = await questions.listPlaces(tx, event)
    return addLast(tx, event, existing, input, null, now)
  })
}

/** Adds the ready-made question `preset` as `addQuestion` would, unless the Event has it already. */
export function addPresetQuestion(
  db: Db,
  orgId: string,
  shortCode: string,
  preset: QuestionPreset,
): Promise<
  Result<Question, 'QUESTION_LIMIT' | 'QUESTION_ALREADY_ADDED' | EventClosed> | undefined
> {
  const now = new Date()
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    const existing = await questions.listPlaces(tx, event)
    if (existing.some((each) => each.preset === preset)) return fail('QUESTION_ALREADY_ADDED')
    return addLast(tx, event, existing, presetQuestions[preset], preset, now)
  })
}

async function addLast(
  tx: events.EventTx,
  event: events.LockedEvent,
  existing: { position: number }[],
  input: QuestionInput,
  preset: QuestionPreset | null,
  now: Date,
): Promise<Result<Question, 'QUESTION_LIMIT'>> {
  if (existing.length >= questionLimits.perEvent) return fail('QUESTION_LIMIT')
  const { label, type, required } = input
  const choices = input.type === 'short_text' ? [] : input.choices
  return ok(
    await questions.insert(
      tx,
      event,
      {
        id: crypto.randomUUID(),
        label,
        type,
        preset,
        requiredSince: required ? now : null,
        position: Math.max(-1, ...existing.map(({ position }) => position)) + 1,
      },
      choices.map((label) => ({ id: crypto.randomUUID(), label })),
    ),
  )
}

/** The `choice` an edit left out though a ticket picked it. */
export interface ChoicePicked {
  ok: false
  reason: 'QUESTION_CHOICE_PICKED'
  choice: Question['choices'][number]
}

/**
 * Changes the question `id` of the Org's Event with `shortCode`, if it is still at `version`,
 * keeping every answer, or returns undefined when the Event has no such question. Callers
 * check the Member may.
 */
export function updateQuestion(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
  version: number,
  input: QuestionEdit,
): Promise<
  | Result<Question, 'QUESTION_CONFLICT' | 'QUESTION_ANSWERED' | EventClosed>
  | ChoicePicked
  | undefined
> {
  return withQuestion(db, orgId, shortCode, id, version, async (tx, event, before, now) => {
    const { label, type, required } = input
    if (type !== before.type && before.answeredCount) return fail('QUESTION_ANSWERED')
    const choices = input.type === 'short_text' ? [] : input.choices
    const stored = new Set(before.choices.map((choice) => choice.id))
    if (choices.some((choice) => choice.id && !stored.has(choice.id)))
      return fail('QUESTION_CONFLICT')
    const kept = new Set(choices.map((choice) => choice.id))
    const picked = await questions.pickedChoiceIds(tx, event, id)
    const refused = before.choices.find((choice) => picked.has(choice.id) && !kept.has(choice.id))
    if (refused) return { ok: false, reason: 'QUESTION_CHOICE_PICKED', choice: refused }
    const updated = await questions.update(
      tx,
      event,
      id,
      version,
      { label, type, requiredSince: required ? (before.requiredSince ?? now) : null },
      choices.map((choice) => ({ id: choice.id ?? crypto.randomUUID(), label: choice.label })),
    )
    return updated && ok(updated)
  })
}

/** Puts the Event's questions in the order of `ids`; of two at once the later wins. Callers check the Member may. */
export function reorderQuestions(
  db: Db,
  orgId: string,
  shortCode: string,
  ids: string[],
): Promise<Result<null, 'QUESTIONS_CHANGED' | EventClosed> | undefined> {
  const now = new Date()
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    if (!namesEachOnce(ids, await questions.idsOnEvent(tx, event))) return fail('QUESTIONS_CHANGED')
    await questions.reorder(tx, event, ids)
    return ok(null)
  })
}

/**
 * Deletes the question `id` of the Org's Event with `shortCode` with its answers, if it is
 * still at `version`, or returns undefined when the Event has no such question. Callers
 * check the Member may.
 */
export function removeQuestion(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
  version: number,
): Promise<Result<null, 'QUESTION_CONFLICT' | EventClosed> | undefined> {
  return withQuestion(db, orgId, shortCode, id, version, async (tx, event) => {
    await questions.remove(tx, event, id, version)
    return ok(null)
  })
}

/** Runs `write` with the Event locked, once it takes edits and has the question `id` at `version`. */
function withQuestion<T>(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
  version: number,
  write: (
    tx: events.EventTx,
    event: events.LockedEvent,
    before: Question,
    now: Date,
  ) => Promise<T | undefined>,
): Promise<T | Result<never, 'QUESTION_CONFLICT' | EventClosed> | undefined> {
  const now = new Date()
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    const before = await questions.find(tx, event, id)
    if (!before) return undefined
    if (before.version !== version) return fail('QUESTION_CONFLICT')
    return write(tx, event, before, now)
  })
}
