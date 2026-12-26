import { describe, expect, it } from 'vitest'
import { answerEditIssue, answerIssue, ticketAnswer } from './answer-input.ts'

const company = {
  id: 'company',
  label: 'Company',
  type: 'short_text',
  required: true,
  choices: [],
} as const
const track = {
  id: 'track',
  label: 'Which track?',
  type: 'pick_one',
  required: true,
  choices: [{ id: 'design' }, { id: 'code' }],
} as const
const diet = {
  id: 'diet',
  label: 'Dietary needs',
  type: 'pick_several',
  required: false,
  choices: [{ id: 'vegan' }, { id: 'halal' }],
} as const
const questions = [company, track, diet]

const acme = { questionId: 'company', text: 'Acme' }
const code = { questionId: 'track', choiceIds: ['code'] }

describe('an answer', () => {
  it.each([
    ['a blank text', { questionId: 'company', text: '  ' }],
    ['a text over 500 characters', { questionId: 'company', text: 'a'.repeat(501) }],
    ['no choice', { questionId: 'track', choiceIds: [] }],
    ['both a text and a choice', { ...acme, ...code }],
  ])('is refused with %s', (_, answer) => {
    expect(ticketAnswer.safeParse(answer).success).toBe(false)
  })

  it('takes 500 characters, trimmed', () => {
    const text = 'a'.repeat(500)
    expect(ticketAnswer.parse({ questionId: 'company', text: ` ${text} ` })).toEqual({
      questionId: 'company',
      text,
    })
  })
})

describe('the answers of an Order', () => {
  it.each([
    ['a text for a pick one', [acme, { questionId: 'track', text: 'Code' }]],
    ['a choice for a short text', [code, { questionId: 'company', choiceIds: ['code'] }]],
    ['two choices for a pick one', [acme, { questionId: 'track', choiceIds: ['design', 'code'] }]],
    ['the same choice twice', [acme, code, { questionId: 'diet', choiceIds: ['vegan', 'vegan'] }]],
    ["another question's choice", [acme, { questionId: 'track', choiceIds: ['vegan'] }]],
    ['a question the Event no longer asks', [acme, code, { questionId: 'gone', text: 'x' }]],
    ['two answers to one question', [acme, acme, code]],
  ])('are outdated with %s, before any that is missing', (_, answers) => {
    expect(answerIssue(questions, [[], answers])).toEqual({
      ok: false,
      reason: 'ANSWERS_OUTDATED',
    })
  })

  it('point to the first required one missing, and its ticket', () => {
    expect(answerIssue(questions, [[acme, code], [acme], []])).toEqual({
      ok: false,
      reason: 'ANSWER_REQUIRED',
      ticket: 2,
      question: { id: 'track', label: 'Which track?' },
    })
  })

  it('are complete without the optional ones, or with several choices', () => {
    const both = { questionId: 'diet', choiceIds: ['vegan', 'halal'] }
    expect(
      answerIssue(questions, [
        [acme, code],
        [both, code, acme],
      ]),
    ).toBeUndefined()
  })
})

describe("a change of a ticket's answers", () => {
  const diets = { questionId: 'diet', choiceIds: ['vegan'] }

  it('is outdated when an answer no longer fits, before one that is cleared', () => {
    const gone = { questionId: 'gone', text: 'x' }
    expect(answerEditIssue(questions, [acme], [gone])).toEqual({
      ok: false,
      reason: 'ANSWERS_OUTDATED',
    })
  })

  it('points to the required answer it clears, not to one that was blank already', () => {
    expect(answerEditIssue(questions, [code, diets], [])).toEqual({
      ok: false,
      reason: 'ANSWER_REQUIRED',
      question: { id: 'track', label: 'Which track?' },
    })
  })

  it.each([
    ['leave a required question blank that was', [acme], [acme, diets]],
    ['clear an optional answer', [acme, code, diets], [acme, code]],
    ['replace a required answer', [acme], [{ ...acme, text: 'Globex' }]],
  ])('may %s', (_, before, after) => {
    expect(answerEditIssue(questions, before, after)).toBeUndefined()
  })
})
