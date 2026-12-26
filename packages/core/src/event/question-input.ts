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

/** What an owner or admin enters for a question of their own. */
export const questionInput = z.discriminatedUnion('type', [
  z.object({ ...asked, type: z.literal('short_text') }),
  z.object({
    ...asked,
    type: z.enum(['pick_one', 'pick_several']),
    /** In the order they show. */
    choices: z
      .array(text(questionLimits.choice))
      .min(questionLimits.minChoices)
      .max(questionLimits.maxChoices),
  }),
])

export type QuestionInput = z.output<typeof questionInput>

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
