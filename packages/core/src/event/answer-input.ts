import { z } from 'zod'
import { text } from './event-input.ts'
import { type QuestionInput, questionLimits } from './question-input.ts'

export const answerLimits = { text: 500 }

const questionId = z.string()

/** A ticket's answer to one question: a text, or the choices picked. Unanswered is left out, never blank. */
export const ticketAnswer = z.union([
  z.strictObject({ questionId, text: text(answerLimits.text) }),
  z.strictObject({
    questionId,
    choiceIds: z.array(z.string()).min(1).max(questionLimits.maxChoices),
  }),
])

export type TicketAnswer = z.output<typeof ticketAnswer>

export const ticketAnswers = z.array(ticketAnswer).max(questionLimits.perEvent)

type AskedQuestion = {
  id: string
  label: string
  type: QuestionInput['type']
  required: boolean
  choices: readonly { id: string }[]
}

function fits(answer: TicketAnswer, question: AskedQuestion | undefined) {
  if (!question) return false
  if ('text' in answer) return question.type === 'short_text'
  const { choiceIds } = answer
  if (question.type === 'short_text') return false
  if (question.type === 'pick_one' && choiceIds.length > 1) return false
  return (
    new Set(choiceIds).size === choiceIds.length &&
    choiceIds.every((id) => question.choices.some((choice) => choice.id === id))
  )
}

/** Whether each of a ticket's `answers` fits one of `questions`, no two the same one. */
export function answersFit(questions: readonly AskedQuestion[], answers: readonly TicketAnswer[]) {
  return (
    new Set(answers.map((answer) => answer.questionId)).size === answers.length &&
    answers.every((answer) =>
      fits(
        answer,
        questions.find(({ id }) => id === answer.questionId),
      ),
    )
  )
}

/** The required ones of `questions` that `answers` leaves out, in order. */
export function missingAnswers<TQuestion extends AskedQuestion>(
  questions: readonly TQuestion[],
  answers: readonly TicketAnswer[],
) {
  return questions.filter(
    ({ id, required }) => required && !answers.some((answer) => answer.questionId === id),
  )
}

export type AnswerIssue =
  | { ok: false; reason: 'ANSWERS_OUTDATED' }
  | {
      ok: false
      reason: 'ANSWER_REQUIRED'
      ticket: number
      question: { id: string; label: string }
    }

/**
 * Why an Order whose tickets have `answers`, a list per ticket, is refused. An outdated answer
 * comes first: the Buyer's form then loads the current questions. Tickets count from 1.
 */
export function answerIssue(
  questions: readonly AskedQuestion[],
  answers: readonly TicketAnswer[][],
): AnswerIssue | undefined {
  if (!answers.every((ticket) => answersFit(questions, ticket)))
    return { ok: false, reason: 'ANSWERS_OUTDATED' }
  for (const [index, ticket] of answers.entries()) {
    const [question] = missingAnswers(questions, ticket)
    if (question) {
      const { id, label } = question
      return { ok: false, reason: 'ANSWER_REQUIRED', ticket: index + 1, question: { id, label } }
    }
  }
  return undefined
}

/** The required ones of `questions` that the answers `before` had and those `after` leave out. */
export function clearedAnswers<TQuestion extends AskedQuestion>(
  questions: readonly TQuestion[],
  before: readonly TicketAnswer[],
  after: readonly TicketAnswer[],
) {
  return missingAnswers(questions, after).filter(({ id }) =>
    before.some((answer) => answer.questionId === id),
  )
}

export type AnswerEditIssue =
  | { ok: false; reason: 'ANSWERS_OUTDATED' }
  | { ok: false; reason: 'ANSWER_REQUIRED'; question: { id: string; label: string } }

/**
 * Why changing a ticket's answers from `before` to `after` is refused. A required question left
 * blank before may stay so: it was added, or made required, after the ticket was sold.
 */
export function answerEditIssue(
  questions: readonly AskedQuestion[],
  before: readonly TicketAnswer[],
  after: readonly TicketAnswer[],
): AnswerEditIssue | undefined {
  if (!answersFit(questions, after)) return { ok: false, reason: 'ANSWERS_OUTDATED' }
  const [question] = clearedAnswers(questions, before, after)
  if (!question) return undefined
  const { id, label } = question
  return { ok: false, reason: 'ANSWER_REQUIRED', question: { id, label } }
}
