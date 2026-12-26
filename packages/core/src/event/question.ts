import { type Db, fail, ok, type Result } from '@venuta/db'
import * as events from '@venuta/db/event/event.repository'
import * as questions from '@venuta/db/event/question.repository'
import { closedToEdits, type EventClosed } from './event.ts'
import {
  presetQuestions,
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
  const now = new Date()
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    const stored = await questions.findVersion(tx, event, id)
    if (stored === undefined) return undefined
    if (stored !== version) return fail('QUESTION_CONFLICT')
    await questions.remove(tx, event, id, version)
    return ok(null)
  })
}
