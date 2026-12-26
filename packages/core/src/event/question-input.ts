import { z } from 'zod'
import { text } from './event-input.ts'

/** Limits shared by the schema and the question form. */
export const questionLimits = {
  /** Questions on one Event. */
  perEvent: 20,
  label: 200,
  minChoices: 2,
  maxChoices: 30,
  choice: 100,
}

const asked = { label: text(questionLimits.label), required: z.boolean() }

/** A question whose choices, in the order they show, are each a `choice`. */
const questionOf = <C extends z.ZodType>(choice: C) =>
  z.discriminatedUnion('type', [
    z.object({ ...asked, type: z.literal('short_text') }),
    z.object({
      ...asked,
      type: z.enum(['pick_one', 'pick_several']),
      choices: z.array(choice).min(questionLimits.minChoices).max(questionLimits.maxChoices),
    }),
  ])

/** What an owner or admin enters for a question of their own. */
export const questionInput = questionOf(text(questionLimits.choice))

export type QuestionInput = z.output<typeof questionInput>

/** What a question becomes. A choice it has already keeps its `id`; one without an `id` is new. */
export const questionEdit = questionOf(
  z.object({ id: z.string().optional(), label: text(questionLimits.choice) }),
).refine(
  (question) => {
    if (question.type === 'short_text') return true
    const ids = question.choices.flatMap(({ id }) => id ?? [])
    return new Set(ids).size === ids.length
  },
  { path: ['choices'] },
)

export type QuestionEdit = z.output<typeof questionEdit>

/** The questions Venuta offers ready-made, in the order it offers them. */
export const questionPresets = ['company', 'job_title', 'dietary', 'accessibility'] as const

export type QuestionPreset = (typeof questionPresets)[number]

/** What each ready-made question starts as; once added, it is like any other. */
export const presetQuestions: Record<QuestionPreset, QuestionInput> = {
  company: { label: 'Company', type: 'short_text', required: true },
  job_title: { label: 'Job title', type: 'short_text', required: true },
  dietary: {
    label: 'Dietary needs',
    type: 'pick_several',
    required: false,
    // The first is a choice, so that a blank always means "hasn't answered".
    choices: ['No dietary needs', 'Vegetarian', 'Vegan', 'Halal', 'Gluten-free'],
  },
  accessibility: { label: 'Accessibility needs', type: 'short_text', required: false },
}
