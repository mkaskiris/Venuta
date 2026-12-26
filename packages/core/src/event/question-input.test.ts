import { describe, expect, it } from 'vitest'
import { questionEdit, questionInput } from './question-input.ts'

const track = {
  label: 'Which track?',
  type: 'pick_one',
  required: true,
  choices: ['Design', 'Code'],
}
const choices = (count: number) => Array.from({ length: count }, (_, i) => `Choice ${i}`)

describe('questionInput', () => {
  it.each([
    ['a short text', { label: 'Badge name', type: 'short_text', required: false }],
    ['a question of 200 characters', { ...track, label: 'a'.repeat(200) }],
    ['2 choices, one of 100 characters', { ...track, choices: ['a'.repeat(100), 'Code'] }],
    ['30 choices', { ...track, type: 'pick_several', choices: choices(30) }],
  ])('accepts %s', (_, question) => {
    expect(questionInput.parse(question)).toEqual(question)
  })

  it.each([
    ['a blank question', { label: '  ' }, 'label'],
    ['a question over 200 characters', { label: 'a'.repeat(201) }, 'label'],
    ['a single choice', { choices: choices(1) }, 'choices'],
    ['31 choices', { choices: choices(31) }, 'choices'],
    ['a blank choice', { choices: ['Design', ' '] }, 'choices.1'],
    ['a choice over 100 characters', { choices: ['a'.repeat(101), 'Code'] }, 'choices.0'],
    ['an unknown type', { type: 'long_text' }, 'type'],
  ])('rejects %s', (_, change, path) => {
    const result = questionInput.safeParse({ ...track, ...change })
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual([path])
  })
})

describe('questionEdit', () => {
  const kept = { id: 'design', label: 'Design' }

  it('accepts new choices beside kept ones', () => {
    const question = { ...track, choices: [kept, { label: 'Code' }, { label: 'Data' }] }
    expect(questionEdit.parse(question)).toEqual(question)
  })

  it.each([
    ['a choice sent twice', [kept, { ...kept, label: 'Code' }], 'choices'],
    ['a single choice', [kept], 'choices'],
    ['a blank choice', [kept, { label: ' ' }], 'choices.1.label'],
  ])('rejects %s', (_, choices, path) => {
    const result = questionEdit.safeParse({ ...track, choices })
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual([path])
  })
})
